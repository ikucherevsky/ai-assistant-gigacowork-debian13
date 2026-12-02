"""Build the local Debian package and installation ZIP with Python 3."""

import argparse
import gzip
import hashlib
import io
import json
from pathlib import Path, PurePosixPath
import tarfile
import zipfile


ROOT = Path(__file__).resolve().parents[2]
PACKAGING = Path(__file__).resolve().parent
PLUGINS = PurePosixPath("opt/r7-office/desktopeditors/editors/sdkjs-plugins")
DOC = "INSTALL-DEBIAN13.md"
BACKENDS = {"gigacowork": "GigaCowork", "multitool": "MultiTool"}
EDITOR_PACKAGE = "r7-ai-assistant-r7-plugins"


def tar_bytes(files, modes=None):
    modes = modes or {}
    raw = io.BytesIO()
    with tarfile.open(fileobj=raw, mode="w", format=tarfile.GNU_FORMAT) as archive:
        directories = {p for name in files for p in PurePosixPath(name).parents if p.name}
        for path in sorted(directories, key=lambda p: (len(p.parts), p)):
            entry = tarfile.TarInfo("./" + str(path))
            entry.type = tarfile.DIRTYPE
            entry.mode = 0o755
            entry.uname = entry.gname = "root"
            archive.addfile(entry)
        for name, data in sorted(files.items()):
            entry = tarfile.TarInfo("./" + name)
            entry.size = len(data)
            entry.mode = modes.get(name, 0o644)
            entry.uname = entry.gname = "root"
            archive.addfile(entry, io.BytesIO(data))
    return gzip.compress(raw.getvalue(), compresslevel=6, mtime=0)


def ar_member(name, data):
    header = f"{name + '/':16}{0:<12}{0:<6}{0:<6}{'100644':8}{len(data):<10}`\n".encode("ascii")
    return header + data + (b"\n" if len(data) % 2 else b"")


def collect(backend, doc):
    files = {}

    def tree(source, target, skip=None):
        for file in sorted(source.rglob("*")):
            relative = file.relative_to(source)
            if skip and skip(relative):
                continue
            if file.is_symlink():
                raise RuntimeError(f"Unexpected symlink: {file}")
            if file.is_file():
                files[str(target.joinpath(*relative.parts))] = file.read_bytes()

    if backend is None:
        for folder in ["plugin", "sidebar-plugin"]:
            source = ROOT / folder
            guid = json.loads((source / "config.json").read_text(encoding="utf-8"))["guid"]
            tree(source, PLUGINS / guid.removeprefix("asc."))
        return files

    package = "r7-ai-assistant-host-" + backend
    app_name = BACKENDS[backend]
    host = PurePosixPath("usr/share") / package
    launcher = "/usr/bin/node /" + str(host / "server/debian-launcher.mjs")
    for name in ["format-model.js", "result-html.js"]:
        files[str(host / "plugin" / name)] = (ROOT / "plugin" / name).read_bytes()
    tree(ROOT / "server", host / "server",
         lambda path: path.name in {"debian-qa-plugin.mjs", "gigacowork-plugin.mjs",
                                    "WindowsUI.cs", "R7Installation.cs", "WindowsUI.manifest"})
    deps = ROOT / "node_modules"
    if not (deps / "@modelcontextprotocol" / "sdk" / "package.json").is_file():
        raise RuntimeError("Run npm ci --omit=dev --ignore-scripts before packaging.")
    tree(deps, host / "node_modules", lambda path: ".bin" in path.parts or path.name == ".package-lock.json")
    for name in ["package.json", "package-lock.json"]:
        files[str(host / name)] = (ROOT / name).read_bytes()
    files[str(host / "debian-variant.json")] = json.dumps({"backend": backend, "appName": app_name}).encode()
    files[f"etc/r7-ai-assistant-{backend}/endpoints.json"] = (
        json.dumps({"hostPort": 47847, "launcherPort": 47848}, indent=2) + "\n"
    ).encode()
    files[f"etc/r7-ai-assistant-{backend}/launcher.json"] = b'{\n  "executable": null\n}\n'
    service = (PACKAGING / "r7-ai-assistant-launcher.service").read_text(encoding="utf-8")
    files[f"usr/lib/systemd/user/r7-ai-assistant-{backend}-launcher.service"] = (
        service.replace("@APP@", app_name).replace("@LAUNCHER@", launcher).encode())
    files[f"etc/xdg/autostart/r7-ai-assistant-{backend}-launcher.desktop"] = (
        f"[Desktop Entry]\nType=Application\nName=AI Assistant ({app_name})\n"
        f"Exec={launcher} desktop-login\nNoDisplay=true\nTerminal=false\n"
    ).encode()
    files[f"usr/share/doc/{package}/{DOC}"] = doc
    return files


def sha256(data):
    return hashlib.sha256(data).hexdigest()


def build_deb(package, version, files, backend=None):
    installed_kib = (sum(len(data) for data in files.values()) + 1023) // 1024
    depends = ""
    conflicts = "r7-ai-assistant-host"
    label = "AI Assistant panels for R7 Desktop Editors"
    if backend:
        depends = "Depends: nodejs (>= 20.19.0), zenity, libglib2.0-bin\nRecommends: wl-clipboard | xclip\n"
        other = next(key for key in BACKENDS if key != backend)
        conflicts += ", r7-ai-assistant-host-" + other
        label = "AI Assistant Host and launcher for " + BACKENDS[backend]
    control = (
        f"Package: {package}\n"
        f"Version: {version}\n"
        "Architecture: all\n"
        "Section: editors\n"
        "Priority: optional\n"
        "Maintainer: AI Assistant Host <codex@users.noreply.github.com>\n"
        f"{depends}Conflicts: {conflicts}\n"
        f"Installed-Size: {installed_kib}\n"
        f"Description: {label}\n"
    )
    md5sums = "".join(f"{hashlib.md5(data, usedforsecurity=False).hexdigest()}  {name}\n" for name, data in sorted(files.items()))
    metadata = {"control": control.encode(), "md5sums": md5sums.encode()}
    if backend is None:
        metadata["preinst"] = (PACKAGING / "preinst").read_text(encoding="utf-8").encode()
        config, = (name for name in files if name.endswith("/connection-config.js"))
    else:
        config = f"etc/r7-ai-assistant-{backend}/endpoints.json"
    conffiles = [config]
    if backend:
        conffiles.append(f"etc/r7-ai-assistant-{backend}/launcher.json")
    metadata["conffiles"] = "".join(f"/{path}\n" for path in conffiles).encode()
    control_tar = tar_bytes(metadata, {"preinst": 0o755})
    deb = b"!<arch>\n" + ar_member("debian-binary", b"2.0\n") + ar_member("control.tar.gz", control_tar) + ar_member("data.tar.gz", tar_bytes(files))
    return f"{package}_{version}_all.deb", deb


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("backend", choices=BACKENDS)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    backend = args.backend
    out = args.output.resolve()
    out.mkdir(parents=True, exist_ok=True)
    version = json.loads((ROOT / "package.json").read_text(encoding="utf-8"))["version"]
    doc = (PACKAGING / DOC).read_text(encoding="utf-8").replace("@BACKEND@", backend)
    loader = {
        "gigacowork": "Используется файл WSC `~/.wsc/config/wsc.json`. [Настройки загрузчика в исходном репозитории](https://github.com/ikucherevsky/ai-assistant-host-debian13#3-запуск-host-внутри-gigacowork)",
        "multitool": "Используется `${XDG_CONFIG_HOME:-$HOME/.config}/gigatool/opencode.json`. Помощник передаёт этот путь в `OPENCODE_CONFIG`. Если модель и плагины в вашей сборке уже настроены в другом файле, укажите его в `loaderConfig` ниже.",
    }[backend]
    diagnostics = (
        "Если запрос долго остаётся в работе, запишите один прогон на стандартных портах через "
        "диагностическую утилиту версии 1.2.0. Отчёт покажет приём запроса служебной сессией, "
        "чтение задачи и возврат результата. "
        "[Диагностическая утилита для MultiTool](https://github.com/ikucherevsky/r7-multitool-doctor-debian13)\n"
        if backend == "multitool" else ""
    )
    doc = (doc.replace("@APP@", BACKENDS[backend]).replace("@VERSION@", version)
           .replace("@LOADER@", loader).replace("@DIAGNOSTICS@\n", diagnostics).encode())
    files = dict([
        build_deb(EDITOR_PACKAGE, version, collect(None, doc)),
        build_deb("r7-ai-assistant-host-" + backend, version, collect(backend, doc), backend)
    ])
    files[DOC] = doc
    for name, data in files.items():
        (out / name).write_bytes(data)
    sums = "".join(f"{sha256(data)}  {name}\n" for name, data in files.items())
    zip_name = f"AI-Assistant-{BACKENDS[backend]}-{version}-Debian13.zip"
    with zipfile.ZipFile(out / zip_name, "w", zipfile.ZIP_DEFLATED) as archive:
        for name, data in files.items():
            archive.writestr(name, data)
        archive.writestr("SHA256SUMS", sums)
    (out / "SHA256SUMS").write_text(sums + f"{sha256((out / zip_name).read_bytes())}  {zip_name}\n", encoding="ascii", newline="\n")
    print(out / zip_name)


if __name__ == "__main__":
    main()
