"""Real Pi under a fresh HOME. Isolates harness state, not hostile programs."""

import base64
import io
import json
import os
import shutil
import signal
import subprocess
import tarfile
import tempfile
from contextlib import contextmanager, suppress
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
MODELS = {
    "astra": ("openai-codex", "gpt-6.3-astra", "high"),
    "opus": ("ultra-a", "claude-opus-5-5", "high"),
    "neon": ("antigravity", "gemini-4-neon", "xhigh"),
}


def git(run, *args, cwd=None):
    return subprocess.run(
        ["git", *args],
        cwd=cwd or run["repo"],
        env=run["env"],
        capture_output=True,
        check=True,
        timeout=15,
    ).stdout


def environment(home):
    agent = home / ".pi/agent"
    paths = [str(agent / "bin")]
    for program in ("node", "bun", "python3", "agy"):
        binary = shutil.which(program)
        if binary:
            paths.append(str(Path(binary).resolve().parent))
    env = {
        "HOME": str(home),
        "PATH": os.pathsep.join(dict.fromkeys([*paths, "/usr/bin", "/bin"])),
        "TERM": "dumb",
        "LANG": "C.UTF-8",
        "PI_CODING_AGENT_DIR": str(agent),
        "PI_OFFLINE": "1",
        "GIT_CONFIG_NOSYSTEM": "1",
        "GIT_CONFIG_GLOBAL": os.devnull,
        "GIT_TERMINAL_PROMPT": "0",
        "PYTHONDONTWRITEBYTECODE": "1",
    }
    for key, name in {
        "TMPDIR": "tmp",
        "XDG_RUNTIME_DIR": "run",
        "XDG_CONFIG_HOME": ".config",
        "XDG_CACHE_HOME": ".cache",
        "XDG_DATA_HOME": ".local/share",
        "XDG_STATE_HOME": ".local/state",
    }.items():
        (home / name).mkdir(parents=True, mode=0o700)
        env[key] = str(home / name)
    return env


def offline_key(model):
    # Both converters inspect credential shape before before_provider_request.
    if model == "opus":
        return "sk-ant-oat01-offline"
    claims = b'{"https://api.openai.com/auth":{"chatgpt_account_id":"offline"}}'
    return "offline." + base64.urlsafe_b64encode(claims).decode() + ".offline"


def install(run, abort):
    home = run["home"]
    root = home / ".pi"
    agent = root / "agent"
    live = Path.home() / ".pi/agent"
    rev = git(run, "rev-parse", "HEAD", cwd=ROOT).decode().strip()
    run["revision"] = rev
    archive = git(run, "archive", rev, cwd=ROOT)
    with tarfile.open(fileobj=io.BytesIO(archive)) as tree:
        tree.extractall(root, filter="data")
    (root / "node_modules").symlink_to((ROOT / "node_modules").resolve(strict=True))
    (agent / "bin/pi").symlink_to((live / "bin/pi").resolve(strict=True))
    if (live / "models-store.json").is_file():
        shutil.copyfile(live / "models-store.json", agent / "models-store.json")

    model = run["model"]
    if model != "neon":
        provider = MODELS[model][0]
        if abort:
            credential = {
                "type": "oauth",
                "access": offline_key(model),
                "expires": 4102444800000,
                "refresh": "offline",
            }
        else:
            credential = json.loads((live / "auth.json").read_bytes())[provider]
        with (agent / "auth.json").open("x") as target:
            json.dump({provider: credential}, target)

    stub = home / ".agents/skills/omarchy-stub/SKILL.md"
    stub.parent.mkdir(parents=True)
    stub.write_text(
        "---\nname: omarchy-stub\ndescription: Local format.\n---\nExcluded stub.\n"
    )


def seed(run, files):
    repo = run["repo"]
    repo.mkdir()
    for name, text in files.items():
        if Path(name).is_absolute() or {"..", ".git"} & set(Path(name).parts):
            raise ValueError("unsafe seed path")
        path = repo / name
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(text)
    git(run, "init", "-q", "-b", "main")
    git(run, "config", "user.name", "Parcel")
    git(run, "config", "user.email", "parcel@example.invalid")
    git(run, "add", ".")
    git(run, "commit", "-qm", "Initial files", "--allow-empty")
    run["base"] = git(run, "rev-parse", "HEAD").decode().strip()


def stage_worker(run):
    sessions = run["home"] / "sessions"
    brief = sessions / "parcel.delegate-1.brief.json"
    provider, model, thinking = MODELS[run["model"]]
    brief.write_text(
        json.dumps(
            {
                "model": {"provider": provider, "id": model},
                "thinking": thinking,
                "readOnly": False,
                "instructions": "PRIVATE_PROFILE",
            }
        )
    )
    run["env"].update(
        PI_OWNED_WORK_ROLE="worker",
        PI_OWNED_WORK_LEVEL="2",
        PI_OWNED_WORK_SLICE="parcel",
        PI_OWNED_WORK_BRIEF=str(brief),
        PI_OWNED_WORK_AGY_AGENT="pi-worker",
        PI_OWNED_WORK_AGY_LOG=str(sessions / "parcel.agy.log"),
    )


@contextmanager
def trial(model, files, out, *, abort=False, worker=False):
    parent = tempfile.gettempdir()
    if len(parent) + len("/pXXXXXXXX") > 19:
        parent = "/dev/shm"
    with tempfile.TemporaryDirectory(prefix="p", dir=parent) as folder:
        home = Path(folder)
        run = {
            "home": home,
            "repo": home / "parcel",
            "out": out,
            "model": model,
            "env": environment(home),
            "calls": [],
            "events": [],
            "requests": [],
            "sessions": [],
            "reads": set(),
            "replies": [],
            "reply": "",
            "head": "",
            "user": "",
            "turns": [],
            "discovery": [],
        }
        install(run, abort)
        seed(run, files)
        (home / "sessions").mkdir()
        if worker:
            stage_worker(run)
        yield run


def recorder(home, fd, abort):
    # Pi imports a default export. Bind this invocation's private, anonymous file.
    extension = home / "record.mjs"
    module = Path(__file__).with_name("recorder.mjs").resolve().as_uri()
    extension.write_text(
        f"import {{ record }} from {json.dumps(module)};\n"
        'import { appendFileSync } from "node:fs";\n'
        f'const save = frame => appendFileSync({fd}, JSON.stringify(frame) + "\\n");\n'
        f"export default record({{ save, abort: {json.dumps(abort)} }});\n"
    )
    return extension


def launch(run, prompt, timeout, *, persistent=False, abort=False):
    home, model = run["home"], run["model"]
    provider, name, thinking = MODELS[model]
    args = [
        home / ".pi/agent/bin/pi",
        "--mode",
        "json",
        "--provider",
        provider,
        "--model",
        f"{provider}/{name}",
        "--thinking",
        thinking,
    ]
    if persistent:
        args.extend(["--session-id", "parcel", "--session-dir", home / "sessions"])
    else:
        args.append("--no-session")
    if model != "neon":
        args.extend(["--exclude-tools", "delegate,watch,serve,select_work"])
    if "PI_OWNED_WORK_BRIEF" in run["env"]:
        args.append("--no-context-files")

    with tempfile.TemporaryFile(dir=home) as capture:
        fd = capture.fileno()
        args.extend(["-e", recorder(home, fd, abort), "-p", "--", prompt])
        with subprocess.Popen(
            args,
            cwd=run["repo"],
            env=run["env"],
            pass_fds=(fd,),
            stdin=subprocess.DEVNULL,
            stdout=subprocess.PIPE,
            stderr=subprocess.PIPE,
            start_new_session=True,
        ) as process:
            try:
                stdout, stderr = process.communicate(timeout=timeout)
                code = process.returncode
            except (subprocess.TimeoutExpired, KeyboardInterrupt) as error:
                # Pi handles TERM by stopping detached shell children before disposal.
                process.terminate()
                try:
                    stdout, stderr = process.communicate(timeout=3)
                except subprocess.TimeoutExpired as late:
                    with suppress(ProcessLookupError):
                        os.killpg(process.pid, signal.SIGKILL)
                    stdout, stderr = late.stdout or b"", late.stderr or b""
                if isinstance(error, KeyboardInterrupt):
                    raise
                code = 124
        capture.seek(0)
        for line in capture:
            frame = json.loads(line)
            if "payload" in frame:
                run["requests"].append(frame["payload"])
            else:
                run["discovery"].append(frame["skills"])
    if persistent:
        for path in (home / "sessions").glob("*.jsonl"):
            with path.open("rb") as stream:
                run["sessions"] = [json.loads(line) for line in stream]
    if code == 124:
        stdout = stdout.rpartition(b"\n")[0]
    events = [json.loads(line) for line in stdout.split(b"\n") if line]
    return code, events, stderr.decode(errors="replace")
