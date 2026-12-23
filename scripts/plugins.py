"""Shared registry for the desktop, settings and smoothium plugin CLI. Never import plugin code here."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import sys
import tempfile

root = Path(__file__).resolve().parents[1]
builtin = root/"desktop/plugins"
user = Path(os.environ.get("XDG_DATA_HOME", Path.home()/".local/share"))/"smoothium/plugins"
config = Path(os.environ.get("XDG_CONFIG_HOME", Path.home()/".config"))/"smoothium"
profile = config/"plugins.json"
runtime = Path(os.environ.get("XDG_RUNTIME_DIR", config))/"smoothium-plugins.json"
identifier = re.compile(r"[a-z][a-z0-9.-]{0,79}")
contributions = {"panel","quick-settings","actions","shortcuts","overlay","overview","launcher","service","help"}
allowed = {"notifications","clipboard.write","input.shortcuts","system.metrics"}


def read(path):
    if path.is_symlink() or not path.is_file() or path.stat().st_size > 262144:
        raise ValueError(f"invalid file: {path.name}")
    return json.loads(path.read_text())


def extract_readme_summary(directory):
    readme = directory/"README.md"
    if readme.is_symlink() or not readme.is_file():
        return "", ""
    try:
        lines = readme.read_text(encoding="utf-8", errors="replace").splitlines()
    except OSError:
        return "", str(readme)
    para = []
    for raw in lines:
        line = raw.strip()
        if not line:
            if para:
                break
            continue
        if line.startswith("#") or line.startswith("|") or line.startswith("```"):
            if para:
                break
            continue
        para.append(line)
    text = " ".join(para)
    text = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", text)
    text = re.sub(r"[`*_]", "", text)
    text = re.sub(r"\s+", " ", text).strip()
    if len(text) > 220:
        text = text[:217].rstrip() + "…"
    return text, str(readme)


def state():
    result = {"enabled":["screenshot","altscape","kdeconnect","window-session","clipboard","keystroke","smoothium-help","recorder","system-monitor"],"settings":{},"sources":{},"grants":{},"hiddenPanel":[]}
    if profile.exists():
        result.update(read(profile))
    return result


def save(data):
    config.mkdir(mode=0o700,parents=True,exist_ok=True)
    with tempfile.NamedTemporaryFile("w",dir=config,delete=False) as f:
        json.dump(data,f,indent=2)
    os.replace(f.name,profile)


def require(condition, reason):
    if not condition:
        raise ValueError(reason)


def valid_value(field, value):
    kind = field.get("type")
    if kind=="integer":
        return type(value) is int and field.get("min",0)<=value<=field.get("max",100)
    if kind=="boolean":
        return type(value) is bool
    if kind=="string" and isinstance(value,str) and len(value)<=256:
        choices = field.get("choices")
        return choices is None or value in choices
    return False


def inspect(directory, system=False):
    require(not directory.is_symlink(), "linked plugin directory")
    manifest = read(directory/"plugin.json")
    require(isinstance(manifest,dict), "invalid manifest")
    pid = manifest.get("id","")
    require(identifier.fullmatch(pid), "invalid plugin id")
    require(system or not (builtin/pid).exists(), "reserved system plugin id")
    require(type(manifest.get("api")) is int and manifest["api"]==1, "unsupported plugin API (expected 1)")
    for key in ("name","version","entry"):
        require(isinstance(manifest.get(key),str) and manifest[key], f"missing {key}")
    for key in ("contributes","permissions","requires"):
        values = manifest.get(key,[] if key=="requires" else None)
        require(isinstance(values,list) and all(isinstance(v,str) for v in values), f"invalid {key}")
    slots = set(manifest["contributes"])
    require(slots and slots<=contributions, "unsupported contribution")
    layer = manifest.get("overlayLayer","modal")
    require(layer in ("modal","capture"), "unsupported overlay layer")
    require(layer=="modal" or "overlay" in slots, "overlay layer requires overlay contribution")
    require(layer!="capture" or system, "capture layer is reserved for built-in plugins")
    require(Path(manifest["entry"]).name==manifest["entry"], "invalid entry")
    entry = directory/manifest["entry"]
    require(entry.parent==directory and not entry.is_symlink() and entry.is_file(),"invalid entry")
    native = entry.suffix in (".tsx",".ts",".mjs",".js",".jsx")
    permissions = set(manifest["permissions"])
    if not system:
        require(permissions <= allowed | {"native"}, "unsupported permission")
        require(native == ("native" in permissions), "native entry requires native permission")
    settings = manifest.get("settings",{})
    require(isinstance(settings,dict), "invalid settings")
    for key,field in settings.items():
        require(identifier.fullmatch(key) and isinstance(field,dict), f"invalid setting: {key}")
        if "choices" in field:
            choices = field["choices"]
            require(field.get("type")=="string" and isinstance(choices,list) and len(choices)>=1 and
                    all(isinstance(c,str) and 0<len(c)<=64 for c in choices), "invalid setting choices")
        require(valid_value(field,field.get("default")), f"invalid setting: {key}")
        require(isinstance(field.get("label",key),str), "invalid setting label")
        if field["type"]=="integer":
            require(all(type(n) is int and abs(n)<=2147483647 for n in (field.get("min",0),field.get("max",100))),
                    "invalid integer bounds")
    keys = manifest.get("shortcuts",{})
    require(isinstance(keys,dict) and bool(keys)==("shortcuts" in slots), "invalid shortcuts")
    require(not keys or "input.shortcuts" in permissions and "actions" in slots,"missing shortcut permission or actions")
    for action,pair in keys.items():
        require(identifier.fullmatch(action) and isinstance(pair,list) and len(pair)==2 and
                all(isinstance(x,str) and x for x in pair), "invalid shortcut")
    widget = {}
    if not native:
        require(entry.suffix==".json" and "overlay" not in slots and "overview" not in slots and "launcher" not in slots and "service" not in slots and "help" not in slots, "unsupported entry")
        widget = read(entry)
        require(isinstance(widget,dict), "invalid widget")
        for key in ("face","sheet"):
            require(isinstance(widget.get(key,""),str), f"invalid {key}")
        require("panel" not in slots or widget.get("face"), "missing panel face")
        actions = widget.get("actions",{})
        require(isinstance(actions,dict) and set(keys)<=actions.keys(), "missing shortcut action")
        for name,action in actions.items():
            require("actions" in slots and identifier.fullmatch(name) and isinstance(action,dict)
                    and isinstance(action.get("text",""),str), "invalid action")
            permission = {"notify":"notifications","copy":"clipboard.write","open":None}
            kind = action.get("type")
            require(kind in permission and (not permission[kind] or permission[kind] in permissions),
                    f"missing permission or invalid action: {name}")
    digest = hashlib.sha256()
    for path in sorted(directory.rglob("*")):
        require(not path.is_symlink() and (path.is_file() or path.is_dir()), "links and special files are not supported")
        if path.is_file():
            digest.update(str(path.relative_to(directory)).encode()+b"\0")
            with path.open("rb") as f:
                digest.update(hashlib.file_digest(f,"sha256").digest())
    metadata = {k:manifest[k] for k in ("id","name","version","api","entry","contributes","permissions")}
    readme_summary, doc_path = extract_readme_summary(directory)
    description = manifest.get("description") if isinstance(manifest.get("description"), str) and manifest["description"].strip() else readme_summary
    return dict(metadata, description=description, docPath=doc_path, overlayLayer=layer, path=str(entry),
                system=system, native=native, settings=settings,
                shortcuts=keys, widget=widget, digest=digest.hexdigest(), requires=manifest.get("requires",[]))


def baseline():
    return os.getenv("DESKTOP_BASELINE","1" if (config/"baseline").exists() else "0")=="1"


def catalog(data, live=False):
    report = {}
    if not live and runtime.exists():
        try:
            report = read(runtime)
            os.kill(report["pid"],0)
        except (OSError,KeyError,ValueError,TypeError):
            report = {}
    result = []
    enabled = data["enabled"]
    for base in (builtin,user):
        if not base.is_dir():
            continue
        for directory in sorted(base.iterdir()):
            pid = directory.name
            if pid.startswith(".") or not directory.is_dir() or (base==user and (builtin/pid).exists()):
                continue
            item = {"id":pid,"name":pid,"enabled":pid in enabled,"active":False,"system":base==builtin}
            try:
                plugin = inspect(directory,base==builtin)
                require(plugin["id"]==pid,"directory and plugin id differ")
                item.update(plugin)
                saved = data["settings"].get(pid,{})
                item["values"] = {k:saved[k] if k in saved and valid_value(v,saved[k]) else v["default"]
                                  for k,v in plugin["settings"].items()}
                reason = ""
                if not item["enabled"]:
                    reason = "disabled"
                elif pid=="screenshot" and os.getenv("SMOOTHIUM_SCREENSHOT")=="0":
                    reason = "disabled by environment"
                elif not item["system"] and baseline():
                    reason = "paused in baseline mode"
                elif not item["system"]:
                    grant = data["grants"].get(pid,{})
                    require(set(plugin["permissions"])<=set(grant.get("permissions",[])), "permission changes: enable again")
                    require(not plugin["native"] or grant.get("digest")==plugin["digest"],"native code changed: enable again")
                if not reason and report.get("digest",{}).get(pid)==plugin["digest"]:
                    require(pid not in report["errors"],report["errors"].get(pid))
                    if plugin["shortcuts"]:
                        item["bound"] = report.get("bound",{}).get(pid,[])
                        item["unbound"] = sorted(set(plugin["shortcuts"])-set(item["bound"]))
                item.update(active=not reason, reason=reason, showInPanel=pid not in data.get("hiddenPanel",[]))
            except (OSError,ValueError,KeyError,TypeError,AttributeError,RecursionError) as error:
                item["error"] = str(error)
            result.append(item)
    return sorted(result,key=lambda p:enabled.index(p["id"]) if p["enabled"] else len(enabled))


def install(data, source, update=None):
    source = source.resolve()
    plugin = inspect(source)
    pid = plugin["id"]
    dest = user/pid
    require(update==pid if update else not dest.exists(), "different id or already installed")
    require(not user.resolve().is_relative_to(source), "source contains the plugin directory")
    user.mkdir(parents=True,exist_ok=True)
    with tempfile.TemporaryDirectory(dir=user) as temp:
        stage = Path(temp)/"new"
        shutil.copytree(source,stage,symlinks=True)
        require(inspect(stage)["digest"]==plugin["digest"], "source changed while installing")
        backup = Path(temp)/"previous"
        if update:
            dest.rename(backup)
        try:
            stage.rename(dest)
        except OSError:
            if update:
                backup.rename(dest)
            raise
    data["sources"][pid] = str(source)
    save(data)
    return pid


def toggle(data,pid,on,trust=False):
    require(identifier.fullmatch(pid),"invalid id")
    if on:
        system = (builtin/pid).is_dir()
        plugin = inspect((builtin if system else user)/pid,system)
        require(plugin["id"]==pid,"directory and plugin id differ")
        if not system:
            require(not plugin["native"] or trust,"native plugins run with full desktop access; use --trust-native")
            data["grants"][pid] = {"permissions":plugin["permissions"],"digest":plugin["digest"]}
        if pid not in data["enabled"]:
            data["enabled"].append(pid)
    else:
        require(pid in data["enabled"] or (user/pid).is_dir() or (builtin/pid).is_dir(),"unknown plugin")
        data["enabled"] = [i for i in data["enabled"] if i!=pid]
        data["grants"].pop(pid,None)
    save(data)


def set_value(data,pid,key,field,value):
    require(valid_value(field,value),"invalid setting value")
    data["settings"].setdefault(pid,{})[key] = value
    save(data)


def set_panel(data,pid,visible):
    require(identifier.fullmatch(pid),"invalid id")
    require((builtin/pid).is_dir() or (user/pid).is_dir(),"unknown plugin")
    hidden = [i for i in data.get("hiddenPanel",[]) if i!=pid]
    if not visible:
        hidden.append(pid)
    data["hiddenPanel"] = hidden
    save(data)


def preferences(window):
    from gi.repository import Adw, Gtk, GLib
    page = Adw.PreferencesPage()
    tools = Adw.PreferencesGroup(title="Plugins",description=(
        "Baseline mode pauses user plugins. Built-in plugins are available." if baseline()
        else "Changes apply immediately. Installed plugins start disabled."))
    page.add(tools)
    install_row = Adw.ActionRow(title="Install from folder",subtitle="Choose a folder containing plugin.json",
                                activatable=True)
    install_row.add_prefix(Gtk.Image(icon_name="folder-open-symbolic"))
    refresh = Gtk.Button(icon_name="view-refresh-symbolic",tooltip_text="Refresh plugins",css_classes=["flat"])
    tools.set_header_suffix(refresh)
    tools.add(install_row)
    groups = []

    def error(message):
        dialog=Adw.AlertDialog(heading="Plugin error",body=str(message))
        dialog.add_response("close","Close")
        dialog.present(window)

    def perform(operation):
        try:
            operation()
        except (ValueError,OSError,TypeError,KeyError,AttributeError) as exc:
            error(exc)
        GLib.idle_add(refresh_page)

    def choose(dialog,result):
        try:
            path=dialog.select_folder_finish(result).get_path()
        except GLib.Error:
            return
        if path:
            perform(lambda:install(state(),Path(path)))

    def switch(row,_,plugin):
        pid=plugin["id"]
        on=row.get_active()
        if on and plugin.get("native") and not plugin["system"]:
            dialog=Adw.AlertDialog(heading=f"Trust {plugin['name']}?",
                body="Native plugins run code with full access to your desktop and files.")
            dialog.add_response("cancel","Cancel")
            dialog.add_response("enable","Trust and enable")
            dialog.set_close_response("cancel")
            dialog.connect("response",lambda _,reply:
                perform(lambda:toggle(state(),pid,True,True)) if reply=="enable" else refresh_page())
            dialog.present(window)
        else:
            perform(lambda:toggle(state(),pid,on))

    def setting(group,pid,key,field,value):
        def commit(new):
            try:
                set_value(state(),pid,key,field,new)
            except (ValueError,OSError) as exc:
                error(exc)
        label=field.get("label",key)
        if field["type"]=="boolean":
            row=Adw.SwitchRow(active=value)
            row.connect("notify::active",lambda row,_:commit(row.get_active()))
        elif field["type"]=="integer":
            row=Adw.SpinRow.new_with_range(field.get("min",0),field.get("max",100),1)
            row.set_value(value)
            row.connect("notify::value",lambda row,_:commit(round(row.get_value())))
        elif field.get("choices"):
            choices=field["choices"]
            row=Adw.ComboRow(model=Gtk.StringList.new(choices))
            if value in choices:
                row.set_selected(choices.index(value))
            row.connect("notify::selected",lambda row,_:commit(choices[row.get_selected()]))
        else:
            row=Adw.EntryRow(show_apply_button=True)
            row.set_text(value)
            row.connect("apply",lambda row:commit(row.get_text()))
        row.set_use_markup(False)
        row.set_title(label)
        group.add(row)

    def show(plugin,data):
        pid=plugin["id"]
        group=Adw.PreferencesGroup()
        groups.append(group)
        page.add(group)
        info=["Built-in" if plugin["system"] else "User",plugin.get("version","")]
        if plugin.get("error"):
            info.append(plugin["error"])
        elif plugin["reason"] and plugin["enabled"]:
            info.append(plugin["reason"])
        row=Adw.SwitchRow(use_markup=False,title=plugin["name"],subtitle=" · ".join(info),
                          active=plugin["enabled"],sensitive=plugin["enabled"] or "path" in plugin)
        row.connect("notify::active",switch,plugin)
        group.add(row)
        if plugin.get("permissions"):
            group.add(Adw.ActionRow(use_markup=False,title="Permissions",subtitle=", ".join(plugin["permissions"])))
        for name,(label,keys) in plugin.get("shortcuts",{}).items():
            trigger = keys.replace("LOGO","Super").replace("SHIFT","Shift")
            if name in plugin.get("unbound",[]):
                trigger += " · not bound"
            group.add(Adw.ActionRow(use_markup=False,title=label,subtitle=trigger))
        for key,field in plugin.get("settings",{}).items():
            setting(group,pid,key,field,plugin["values"][key])
        if pid in data["sources"]:
            update=Adw.ActionRow(title="Update from source",activatable=True)
            update.connect("activated",lambda _:perform(lambda:install(state(),Path(data["sources"][pid]),pid)))
            group.add(update)

    def refresh_page(*_):
        for group in groups:
            page.remove(group)
        groups.clear()
        try:
            data=state()
            for plugin in catalog(data):
                show(plugin,data)
        except (OSError,ValueError,TypeError,KeyError,AttributeError) as exc:
            error(exc)

    install_row.connect("activated",lambda _:Gtk.FileDialog(title="Install plugin").select_folder(window,None,choose))
    refresh.connect("clicked",refresh_page)
    refresh_page()
    return page


def main():
    parser = argparse.ArgumentParser(prog="smoothium plugin")
    commands = parser.add_subparsers(dest="command",required=True)
    for name in ("list","doctor","install","update","enable","disable","set","panel"):
        sub = commands.add_parser(name)
        if name in ("list","doctor"):
            sub.add_argument("--json",action="store_true")
            sub.add_argument("--live",action="store_true",help=argparse.SUPPRESS)
        else:
            sub.add_argument("id",metavar="PATH" if name=="install" else "ID")
        if name=="enable":
            sub.add_argument("--trust-native",action="store_true")
        if name=="set":
            sub.add_argument("key")
            sub.add_argument("value")
        if name=="panel":
            sub.add_argument("visibility",choices=("show","hide"))
    args = parser.parse_args()
    data = state()
    cmd = args.command
    if cmd in ("list","doctor"):
        items = catalog(data,args.live)
        if args.json:
            print(json.dumps(items))
        else:
            for p in items:
                status = p.get("error") or p["reason"] or "enabled"
                print(p["id"],p.get("version","?"),"API",p.get("api","?"),status,", ".join(p.get("contributes",[])))
                if cmd=="doctor":
                    print("  permissions:",", ".join(p.get("permissions",[])) or "none",
                          " requires:",", ".join(p.get("requires",[])) or "none")
                    if "bound" in p:
                        print("  bound:",", ".join(p["bound"]) or "none")
                    if p.get("unbound"):
                        print("  unavailable:",", ".join(p["unbound"]))
        return int(cmd=="doctor" and any("error" in p or p.get("unbound") for p in items))
    if cmd=="install":
        example = root/"examples/plugins"/args.id
        path = example if identifier.fullmatch(args.id) and example.is_dir() else Path(args.id)
        print("Installed:",install(data,path))
    elif cmd=="update":
        require(args.id in data["sources"],"no local installation source")
        print("Updated:",install(data,Path(data["sources"][args.id]),args.id))
    elif cmd=="set":
        plugin = next((p for p in catalog(data) if p["id"]==args.id),None)
        require(plugin and args.key in plugin.get("settings",{}),"unknown setting")
        field = plugin["settings"][args.key]
        value = args.value if field["type"]=="string" else json.loads(args.value)
        set_value(data,args.id,args.key,field,value)
    elif cmd=="panel":
        set_panel(data,args.id,args.visibility=="show")
    else:
        toggle(data,args.id,cmd=="enable",getattr(args,"trust_native",False))


if __name__=="__main__":
    try:
        sys.exit(main())
    except (ValueError,OSError,TypeError,KeyError,AttributeError,RecursionError) as error:
        sys.exit(f"Plugins: {error}")
