"""打包插件产物为 zip（UTF-8 文件名，解压后顶层即插件目录）。

全量 ZIP_DEFLATE 压缩。实测上游 8944 个文件：STORED 75.7 MB vs DEFLATE6 31.2 MB
（省 59%，耗时仅多约 1.8 秒），node_modules 里的 JS 是文本，二次压缩收益很高。
"""
import json
import os
import zipfile

root = os.path.dirname(os.path.abspath(__file__))
with open(os.path.join(root, "package.json"), encoding="utf-8") as f:
    version = json.load(f)["version"]
out = os.path.join(root, "kz-plugin-music-front-v" + version + ".zip")
src = os.path.join(root, "kz-plugin-music-front")

stored = 0
deflated = 0
with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED, compresslevel=6) as zf:
    for dirpath, _dirs, files in os.walk(src):
        for name in files:
            full = os.path.join(dirpath, name)
            arcname = os.path.relpath(full, root).replace(os.sep, "/")
            zi = zipfile.ZipInfo.from_file(full, arcname)
            zi.compress_type = zipfile.ZIP_DEFLATED
            # 压缩级别由 ZipFile(compresslevel=6) 统一控制（Python 3.7+）。
            # 不设 zi.compress_level —— 该属性 Python 3.13 才有，CI 的 3.11 会 AttributeError。
            with open(full, "rb") as fh, zf.open(zi, "w") as dest:
                dest.write(fh.read())

size_mb = os.path.getsize(out) / 1024 / 1024
print("  %s / %.1f MB" % (os.path.basename(out), size_mb))
