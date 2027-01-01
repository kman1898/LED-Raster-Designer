"""
The tools an assistant has: the list of them, and the way a call gets to the
app's page and back.

WHERE A TOOL IS WRITTEN. One area is two files, and nothing else is touched:

    src/assistant_areas/<area>.py             what each tool is called, says
                                              and takes (TOOLS, a list of
                                              tool(...))
    src/static/js/assistant-<area>.js         what each does, in the page
                                              (export const tools = {name:
                                              handler})

Both are found by their name. Read app-assistant.js for what a handler is
given and gives back. A new area has its line in assistant_finder.py, which
has the short list of tools and the way to the rest.

HOW A CALL RUNS. The arguments are held to the tool's schema here. Then the
app's own page does the work with the actions a hand uses, because the rules,
the undo history and most of the paperwork live there: the call goes over the
page's socket ('assistant_call'), and its answer comes back as a request
(/api/assistant/answer; a picture is too big for a socket message). ONE page
is asked: of those open on this computer, the one last in front. One call at
a time.
"""
import importlib
import json
import pkgutil
import secrets
import threading
import time

import assistant_link
import assistant_schema as schema

# What a tool does to the show.
READ = 'read'              # looks, changes nothing
CHANGE = 'change'          # one undo step, or a step of a batch
ACT = 'act'                # changes something that is no undo step (undo, a save)

CALL_S = 60.0              # a page has this long to answer
ASK_S = 60.0               # and a person this long to press Allow
GONE_S = 10.0              # a page whose socket dropped may be back, or only be busy
QUEUE_S = 30.0             # another call is given this long to finish
ANSWER_MAX = 200000        # the text of one answer: a page of a list, never a whole show
CALLS_A_MINUTE = 600


class Tool:
    def __init__(self, name, title, description, takes, kind, *, batch=None,
                 idempotent=None, destructive=False, seconds=CALL_S, run=None):
        self.name, self.title, self.description = name, title, description
        self.input, self.kind = takes, kind
        # what changes the show may be a step of a batch; what cannot be
        # undone may not
        self.batch = kind != ACT if batch is None else batch
        self.idempotent = kind == READ if idempotent is None else idempotent
        self.destructive, self.seconds, self.run = destructive, seconds, run
        self.area = None

    def listed(self):
        """The tool as tools/list has it: what a program needs to pick it and
        call it, and nothing it would take for granted (a hint left out has
        the protocol's own default)."""
        hints = {'readOnlyHint': self.kind == READ, 'openWorldHint': False}
        if self.kind != READ:
            hints['destructiveHint'] = self.destructive
            if self.idempotent:
                hints['idempotentHint'] = True
        return {'name': self.name, 'title': self.title, 'description': self.description,
                'inputSchema': schema.brief(self.input), 'annotations': hints}


def read(name, title, description, /, *required, seconds=CALL_S, run=None, batch=None, **takes):
    """A tool that only looks."""
    return Tool(name, title, description, schema.fields(*required, **takes), READ,
                seconds=seconds, run=run, batch=batch)


def change(name, title, description, /, *required, destructive=False, idempotent=True, batch=None,
           seconds=CALL_S, **takes):
    """A tool that changes the show: dry_run is on every one of them, and
    its answer has the same shape as every other's (the instructions say it)."""
    return Tool(name, title, description, schema.fields(*required, **takes, dry_run=schema.DRY_RUN),
                CHANGE, destructive=destructive, idempotent=idempotent, batch=batch,
                seconds=seconds)


def act(name, title, description, /, *required, destructive=False, idempotent=False,
        seconds=CALL_S, **takes):
    """A tool that does something no undo step takes back."""
    return Tool(name, title, description, schema.fields(*required, **takes), ACT,
                destructive=destructive, idempotent=idempotent, seconds=seconds)


# ── The list ──────────────────────────────────────────────────────────────

_tools = None
_lock = threading.RLock()


def all_tools():
    """{name: Tool}, every area's, in the areas' own order."""
    global _tools
    with _lock:
        if _tools is None:
            import assistant_areas
            found = {}
            for name in sorted(m.name for m in pkgutil.iter_modules(assistant_areas.__path__)):
                for t in importlib.import_module(f'assistant_areas.{name}').TOOLS:
                    if t.name in found:
                        raise ValueError(f'two tools are called {t.name}')
                    t.area = name
                    found[t.name] = t
            _tools = found
        return _tools


def find(name):
    import assistant_finder
    return all_tools().get(name) or assistant_finder.TOOLS.get(name)


def listed():
    """tools/list, as the person has it: short, or every tool."""
    import assistant_finder
    return assistant_finder.listed(assistant_link.every_tool())


# ── The page that is asked ────────────────────────────────────────────────

_pages = {}                # page id -> {'sid', 'run', 'front': when it was last in front}
_calls = {}                # call id -> the call waiting
_heard = threading.Condition(_lock)
_turn = threading.Lock()   # one call at a time


def reset():
    with _heard:
        _pages.clear()
        _calls.clear()
        _minute.clear()
        _last.clear()


def page_here(sid, page, run, front):
    """A designer page on this computer said it is open, or in front. `run`
    is one load of it: loaded again, it has forgotten what it was asked."""
    if not isinstance(page, str) or not page or not sid:
        return
    with _heard:
        now = time.monotonic()
        known = _pages.get(page)
        at = now if front or not known else known['front']
        _pages[page] = {'sid': sid, 'run': run, 'front': at}
        for c in _calls.values():
            if c['page'] == page and c['run'] == run:
                c['sid'], c['gone'] = sid, None


def page_gone(sid):
    with _heard:
        for page in [p for p, d in _pages.items() if d['sid'] == sid]:
            del _pages[page]
        for c in _calls.values():
            if c['sid'] == sid:
                c['gone'] = time.monotonic()
        _heard.notify_all()


def _front_page():
    with _lock:
        if not _pages:
            return None
        page = max(_pages, key=lambda p: _pages[p]['front'])
        return page, _pages[page]['sid'], _pages[page]['run']


def page_waits(sid, call_id, seconds):
    """The page is waiting for the person: its answer takes that much longer."""
    with _heard:
        c = _calls.get(call_id)
        if c and c['sid'] == sid and isinstance(seconds, (int, float)):
            c['until'] += max(0.0, min(float(seconds), ASK_S + 15))


def page_answered(page, call_id, answer):
    """The page's answer to a call. False when nobody waits for it."""
    with _heard:
        c = _calls.get(call_id)
        if not c or c['page'] != page or c['answer'] is not None:
            return False
        c['answer'] = answer
        _heard.notify_all()
        return True


NO_PAGE = ('The app is running, but its page is not open in a browser on this computer. '
           'Ask the person to open LED Raster Designer from its icon, then try again.')
PAGE_CLOSED = ('The page of LED Raster Designer was closed or reloaded before it answered. '
               'Look at the show before you try again: the change may or may not be there.')
PAGE_SILENT = ('LED Raster Designer did not answer in time, and was told to drop the request. '
               'Look at the show before you try again.')
BUSY = 'LED Raster Designer is still working on another request. Try again in a moment.'


def ask_page(payload, seconds):
    """Send a call to the page and wait for its answer: a dict with 'result'
    or 'error'."""
    import app
    if not _turn.acquire(timeout=QUEUE_S):
        return {'error': BUSY}
    call_id = secrets.token_hex(8)
    try:
        front = _front_page()
        if front is None:
            return {'error': NO_PAGE}
        page, sid, run = front
        with _heard:
            c = _calls[call_id] = {'page': page, 'sid': sid, 'run': run, 'answer': None, 'gone': None,
                                   'until': time.monotonic() + seconds}
        app.socketio.emit('assistant_call', {**payload, 'id': call_id}, to=sid)
        with _heard:
            while c['answer'] is None:
                now = time.monotonic()
                ends = c['until'] if c['gone'] is None else min(c['until'], c['gone'] + GONE_S)
                if now >= ends:
                    break
                _heard.wait(min(ends - now, 0.5))
            answer, gone, sid = c['answer'], c['gone'], c['sid']
        if answer is not None:
            return answer
        if gone is not None:
            return {'error': PAGE_CLOSED}
        app.socketio.emit('assistant_drop', {'id': call_id}, to=sid)
        return {'error': PAGE_SILENT}
    finally:
        with _heard:
            _calls.pop(call_id, None)
        _turn.release()


# ── A call ────────────────────────────────────────────────────────────────

_minute = []               # when the last calls were made
_last = {}                 # who asked last, and when


def note_client(name):
    """A request came in with the right key, from the program `name` (its
    own word for itself)."""
    with _lock:
        if isinstance(name, str) and name.strip():
            _last['name'] = name.strip()[:80]
        _last['at'] = time.time()


def last_client():
    """{'name', 'seconds' since} of the last request, or None."""
    with _lock:
        if 'at' not in _last:
            return None
        return {'name': _last.get('name') or '', 'seconds': max(0, int(time.time() - _last['at']))}


def _too_many():
    with _lock:
        now = time.monotonic()
        while _minute and now - _minute[0] > 60:
            _minute.pop(0)
        if len(_minute) >= CALLS_A_MINUTE:
            return True
        _minute.append(now)
        return False


def refusal(tool, args):
    """Why this call is not one the tool takes, or None."""
    why = schema.problem(args, tool.input)
    if why:
        return why
    if tool.name == 'run_batch':
        for i, step in enumerate(args['calls']):
            t = find(step['tool'])
            at = f'calls[{i}]'
            if t is None:
                return f'{at}.tool: there is no tool called {step["tool"]}.'
            if not t.batch:
                return f'{at}.tool: {t.name} cannot be part of a batch; call it on its own.'
            why = schema.problem(step.get('arguments') or {}, t.input)
            if why:
                return f'{at} ({t.name}): {why}'
            if (step.get('arguments') or {}).get('dry_run') and not args.get('dry_run'):
                return f'{at}.arguments.dry_run: say dry_run for the whole batch, not for one step.'
    return None


def _payload(tool, args):
    out = {'tool': tool.name, 'title': tool.title, 'area': tool.area, 'kind': tool.kind, 'args': args}
    if tool.name == 'run_batch':
        steps = [(find(s['tool']), s.get('arguments') or {}) for s in args['calls']]
        out['steps'] = [_payload(t, a) for t, a in steps]
    return out


def _failed(message):
    return {'content': [{'type': 'text', 'text': message}], 'isError': True}


def call(name, args):
    """Run a tool: the result of a tools/call. What goes wrong is said in
    the result, in words the assistant can act on."""
    import assistant_finder
    from app import log_event
    tool = find(name)
    if _too_many():
        return _failed(f'More than {CALLS_A_MINUTE} calls in a minute. Wait a little, and use the '
                       'tools that take a list or a filter, or run_batch.')
    why, by = refusal(tool, args), {}
    if not why and name in assistant_finder.RUNS:
        # from here on it is the call of that tool, as if it was made directly
        by = {'by': name}
        inner, why = assistant_finder.through(name, args)
        if not why:
            tool, name, args = inner, inner.name, args.get('arguments') or {}
            why = refusal(tool, args)
    if why:
        log_event('assistant_call_refused', {'tool': name, 'why': why, **by}, area='app')
        return _failed(why)
    started = time.monotonic()
    if tool.run is not None:
        try:
            answer = {'result': tool.run(args)}
        except ValueError as exc:
            answer = {'error': str(exc)}
    else:
        payload = _payload(tool, args)
        payload['allowed'] = assistant_link.allowed()
        answer = ask_page(payload, tool.seconds)
    out = _result(answer)
    log_event('assistant_call', {
        'tool': name, **by, 'fields': sorted(args), 'ms': int((time.monotonic() - started) * 1000),
        **({'steps': [s['tool'] for s in args['calls']][:40]} if name == 'run_batch' else {}),
        **({'error': out['content'][0]['text'][:300]} if out.get('isError') else {}),
    }, area='app')
    return out


def _result(answer):
    if answer.get('error'):
        return _failed(str(answer['error']))
    result = answer.get('result')
    if not isinstance(result, dict):
        return _failed('LED Raster Designer gave no answer to that.')
    content = []
    image = result.pop('image', None)
    if isinstance(image, dict) and image.get('data'):
        content.append({'type': 'image', 'data': image['data'], 'mimeType': image.get('mimeType') or 'image/png'})
    text = json.dumps(result, ensure_ascii=False, separators=(',', ':'), default=str)
    if len(text) > ANSWER_MAX:
        return _failed(f'The answer is {len(text)} letters long. Ask for less: a limit, fewer screens, or a filter.')
    content.append({'type': 'text', 'text': text})
    return {'content': content, 'structuredContent': result, 'isError': False}
