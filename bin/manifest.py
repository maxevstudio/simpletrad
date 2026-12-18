#!/usr/bin/env python3
"""Écrit simpletrad.json, le manifeste lu par includes/class-updater.php sur chaque site.

Vérifie que toutes les versions concordent et, si un tag est donné (bin/manifest.py v1.1.0),
qu'il correspond. À lancer depuis la racine du plugin.
"""
import json
import os
import re
import sys

repo = os.environ.get("GITHUB_REPOSITORY", "maxevstudio/simpletrad")


def find(path, pattern):
    match = re.search(pattern, open(path, encoding="utf-8").read(), re.M)
    return match.group(1) if match else None


version = find("simpletrad.php", r"^ \* Version:\s*(\S+)")
others = {
    "constante SIMPLETRAD_VERSION": find("simpletrad.php", r"'SIMPLETRAD_VERSION', '([^']+)'"),
    "readme.txt": find("readme.txt", r"^Stable tag:\s*(\S+)"),
    "package.json": json.load(open("package.json", encoding="utf-8"))["version"],
}
if len(sys.argv) > 1:
    others["tag"] = sys.argv[1].removeprefix("v")
wrong = {name: found for name, found in others.items() if found != version}
if wrong:
    sys.exit(f"Version de l'en-tête {version}, mais : {wrong}")

changelog = open("CHANGELOG.md", encoding="utf-8").read()
section = re.search(r"^## \[" + re.escape(version) + r"\][^\n]*\n(.*?)(?=^## \[|\Z)", changelog, re.S | re.M)
if not section:
    sys.exit(f"Pas de section [{version}] dans CHANGELOG.md")

with open("simpletrad.json", "w", encoding="utf-8") as manifest:
    json.dump(
        {
            "version": version,
            "package": f"https://github.com/{repo}/releases/download/v{version}/simpletrad.zip",
            "url": f"https://github.com/{repo}/releases/tag/v{version}",
            "changelog": section.group(1).strip(),
        },
        manifest,
        ensure_ascii=False,
        indent=2,
    )
print(f"simpletrad.json ({version})")
