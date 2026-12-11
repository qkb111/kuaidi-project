"""Build with JDK 17 and Android SDK 35. Uses a persistent, local test signing key."""
from pathlib import Path
from html.parser import HTMLParser
import os
import secrets
import shutil
import subprocess
import tempfile
import zipfile

project = Path(__file__).resolve().parent
cache = Path(tempfile.gettempdir()) / "campus-apk-tools"
out = project / "build"
out.mkdir(exist_ok=True)


def executable(env, fallback, name):
    if os.environ.get(env):
        return Path(os.environ[env]) / name
    return next(cache.glob(fallback + "/" + name))


java = executable("JAVA_HOME", "jdk/*", "bin/java.exe").parent
tools = executable("ANDROID_BUILD_TOOLS", "build-tools/*", "aapt.exe").parent
android = executable("ANDROID_PLATFORM", "platform/*", "android.jar")
env = dict(os.environ, JAVA_HOME=str(java.parent))


def run(*args):
    subprocess.run([str(arg) for arg in args], check=True, env=env)


class IdentityLink(HTMLParser):
    def __init__(self):
        super().__init__()
        self.links = []

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if tag == "a" and "barcode-open" in attrs.get("class", "").split():
            self.links.append(attrs["href"])


with tempfile.TemporaryDirectory() as tmp:
    work = Path(tmp)
    classes = work / "classes"
    classes.mkdir()
    run(java / "javac.exe", "-encoding", "UTF-8", "--release", "8", "-classpath", android,
        "-d", classes, *sorted((project / "src").glob("*.java")))
    with zipfile.ZipFile(work / "app.jar", "w") as jar:
        for item in classes.rglob("*.class"):
            jar.write(item, item.relative_to(classes))
    run(java / "java.exe", "-cp", tools / "lib/d8.jar", "com.android.tools.r8.D8",
        "--min-api", "26", "--lib", android, "--output", work, work / "app.jar")
    apk = work / "resources.apk"
    assets = work / "assets"
    shutil.copytree(project / "assets", assets)
    site = assets / "site"
    site.mkdir()
    for name in ("index.html", "map.html", "style.css", "notify.html", "js/pickup-parser.js", "js/notify-sync.js"):
        target = site / name
        target.parent.mkdir(exist_ok=True)
        shutil.copyfile(project.parent / name, target)
    # The Android pickup card queries in place, unlike the public web link.
    home = site / "index.html"
    html = home.read_text(encoding="utf-8")
    html = html.replace("打开菜鸟待取件", "查询待取件码").replace("打开菜鸟驿站 · 查看待取列表", "查看我的待取件码")
    home.write_text(html.replace("去菜鸟 →", "查询 →"), encoding="utf-8")
    link = IdentityLink()
    link.feed((project.parent / "barcode.html").read_text(encoding="utf-8"))
    if len(link.links) != 1 or not link.links[0].startswith("https://pages-fast.m.taobao.com/"):
        raise ValueError("Expected one official identity link in barcode.html")
    (assets / "identity-url.txt").write_text(link.links[0], encoding="utf-8")
    run(tools / "aapt.exe", "package", "-f", "-M", project / "AndroidManifest.xml",
        "-A", assets, "-I", android, "-F", apk)
    with zipfile.ZipFile(apk, "a", zipfile.ZIP_DEFLATED) as package:
        package.write(work / "classes.dex", "classes.dex")
    aligned = work / "aligned.apk"
    run(tools / "zipalign.exe", "-p", "4", apk, aligned)
    keys = Path.home() / ".android" / "campus-parcel-test"
    keys.mkdir(parents=True, exist_ok=True)
    key = keys / "test.p12"
    password = keys / "key.pass"
    if not key.exists():
        password.write_text(secrets.token_hex(24), encoding="ascii")
        run(java / "keytool.exe", "-genkeypair", "-alias", "campus-test", "-keystore", key,
            "-storepass:file", password, "-keyalg", "RSA", "-keysize", "2048", "-validity",
            "3650", "-dname", "CN=Campus Pickup Local Test")
    signed = out / "campus-parcel.apk"
    signer = tools / "lib/apksigner.jar"
    run(java / "java.exe", "-jar", signer, "sign", "--ks", key, "--ks-pass", "file:"+str(password),
        "--out", signed, aligned)
    run(java / "java.exe", "-jar", signer, "verify", signed)
    print(signed)
