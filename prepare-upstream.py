"""把内置上游服务（含生产依赖）复制到插件构建产物目录。

在 npm run build 之后、pack.py 之前由构建.bat 调用。
把 <root>/upstream/<平台> 整个复制到 <root>/kz-plugin-music-front/upstream/<平台>，
并剔除 node_modules 里运行时用不到的开发文件（.d.ts / .map / 文档 / zod 源码副本）。

只清理产物副本，不动 upstream/ 源码，所以重复构建始终可复现。
"""
import fnmatch
import os
import shutil
import subprocess
import sys

root = os.path.dirname(os.path.abspath(__file__))
src_root = os.path.join(root, "upstream")
dst_root = os.path.join(root, "kz-plugin-music-front", "upstream")

if not os.path.isdir(src_root):
    print("  [upstream] source dir missing: upstream/")
    sys.exit(1)

PLATFORMS = ["qq", "netease", "kugou"]
ENTRY_FILES = ["server.cjs", "worker.cjs", "android-worker.cjs"]
total = 0

# 源码仓库不含 node_modules（GitHub 不传依赖）。构建时若缺依赖，用 lock 精确安装，
# 让使用者 clone 后直接一键构建，无需手动进三个目录装依赖。
def ensure_deps(p):
    nm = os.path.join(src_root, p, "node_modules")
    if os.path.isdir(nm):
        return True
    pkg = os.path.join(src_root, p, "package.json")
    lock = os.path.join(src_root, p, "package-lock.json")
    if not os.path.isfile(pkg):
        print("  [upstream] %s missing package.json" % p)
        return False
    print("  [upstream] %s 无 node_modules，正在从 lock 安装依赖…" % p)
    npm = "npm.cmd" if os.name == "nt" else "npm"
    cmd = [npm, "ci", "--ignore-scripts", "--omit=dev", "--no-audit", "--no-fund"]
    if not os.path.isfile(lock):
        print("  [upstream] %s 无 lock，回退 npm install --omit=dev" % p)
        # 必须带 --ignore-scripts：qq/netease 的 prepare 脚本是 husky（devDependency），
        # --omit=dev 下 husky 未安装，执行 prepare 会失败（CI 等干净环境必现）。
        cmd = [npm, "install", "--ignore-scripts", "--omit=dev", "--no-audit", "--no-fund"]
    try:
        r = subprocess.run(cmd, cwd=os.path.join(src_root, p), shell=(os.name == "nt"))
        if r.returncode != 0:
            print("  [upstream] %s 依赖安装失败" % p)
            return False
    except Exception as e:
        print("  [upstream] %s 依赖安装异常: %s" % (p, e))
        return False
    return os.path.isdir(nm)

for p in PLATFORMS:
    if not ensure_deps(p):
        sys.exit(1)

# 统一进程入口（单进程 + 三 Worker 的调度器与承载器）单独复制到 upstream 根目录
os.makedirs(dst_root, exist_ok=True)
for f in ENTRY_FILES:
    s = os.path.join(src_root, f)
    if not os.path.isfile(s):
        print("  [upstream] missing entry: %s" % f)
        sys.exit(1)
    shutil.copy2(s, os.path.join(dst_root, f))
    print("  [upstream] entry %s copied" % f)

for p in PLATFORMS:
    s = os.path.join(src_root, p)
    d = os.path.join(dst_root, p)
    if not os.path.isdir(s):
        print("  [upstream] missing: %s" % p)
        sys.exit(1)
    # 用覆盖复制，不用 rmtree（避免触发批量删除保护，且结构稳定时覆盖即足够）
    shutil.copytree(s, d, dirs_exist_ok=True)
    size = sum(
        os.path.getsize(os.path.join(dp, f))
        for dp, _dn, fn in os.walk(d) for f in fn
    )
    total += size
    print("  [upstream] %s -> %.1f MB" % (p, size / 1024 / 1024))

print("  [upstream] total %.1f MB" % (total / 1024 / 1024))

# --- 关键运行时文件校验（fail fast）---
# 上传脚本的目录名排除规则曾误删 upstream/qq/dist、upstream/netease/plugins、
# upstream/netease/data，导致 CI 打出的包装到服务器后 worker 直接 MODULE_NOT_FOUND
# 反复崩溃（502）。在这里显式断言这些文件必须存在，缺任一个就中止打包，
# 避免再把坏包发布出去。路径相对各平台产物副本根目录。
REQUIRED_FILES = {
    "qq": [
        "dist/src/app.js",
        "dist/src/config/index.js",
    ],
    "netease": [
        "app.js",
        "plugins/upload.js",
        "plugins/songUpload.js",
        "data/china_ip_ranges.txt",
        "data/deviceid.txt",
    ],
    "kugou": [
        "app.js",
    ],
}
missing = []
for pf, rels in REQUIRED_FILES.items():
    for rel in rels:
        if not os.path.isfile(os.path.join(dst_root, pf, *rel.split("/"))):
            missing.append("%s/%s" % (pf, rel))
if missing:
    print("  [upstream] 致命：产物缺少运行时必需文件：")
    for m in missing:
        print("    - " + m)
    print("  这些文件通常是被上传脚本的目录排除规则（dist/data/plugins/config）误删。")
    print("  请检查 upload-github.bat 的 $GH_UPSTREAM_KEEP_DIRS 是否包含对应目录，")
    print("  并确认本地 upstream/ 源码中这些文件存在后重新上传。拒绝打包。")
    sys.exit(2)

# --- 瘦身后处理：只清理产物副本里的开发期文件，不动源码 ---
# 规则保守：仅删运行时绝不会 require 的类型声明、source map、文档、示例。
# LICENSE/NOTICE 一律保留（许可证合规要求）。
TRIM_DIR_PATTERNS = ("test", "tests", "__tests__", "spec", "specs", "examples", "example")
TRIM_FILE_PATTERNS = (
    "*.d.ts", "*.d.cts", "*.d.mts", "*.map",
    "README", "README.*", "readme", "readme.*",
    "CHANGELOG", "CHANGELOG.*", "CONTRIBUTING", "CONTRIBUTING.*",
    # 注意：不能加 HISTORY / HISTORY.* —— jsdom 里有真实模块
    # lib/jsdom/living/generated/History.js，误删会让网易云 Worker 启动失败。
    ".eslintrc*", ".prettierrc*",
)
KEEP_FILES = {"LICENSE", "LICENSE.md", "LICENSE.txt", "NOTICE", "NOTICE.txt"}

# zod 4.x 包内 src/ 是 TypeScript 源码，package.json exports 的 "@zod/source"
# 条件仅在源码调试构建下生效；运行时 require('zod') 走 index.cjs。
# 只删这一个已知包的 src/，不泛化到其他包。
ZOD_SRC = os.path.join(dst_root, "qq", "node_modules", "zod", "src")

removed_bytes = 0
removed_count = 0


def trim_dir(d):
    global removed_bytes, removed_count
    for cur, dirs, files in os.walk(d, topdown=True):
        # 剪掉不需要的子目录，避免深入遍历
        keep = []
        for name in dirs:
            low = name.lower()
            if low == ".bin" or low in TRIM_DIR_PATTERNS:
                shutil.rmtree(os.path.join(cur, name), ignore_errors=True)
                removed_count += 1
                continue
            keep.append(name)
        dirs[:] = keep
        for name in files:
            if name in KEEP_FILES:
                continue
            matched = any(fnmatch.fnmatch(name, pat) for pat in TRIM_FILE_PATTERNS)
            if matched:
                full = os.path.join(cur, name)
                try:
                    removed_bytes += os.path.getsize(full)
                    os.remove(full)
                    removed_count += 1
                except OSError:
                    pass

for p in PLATFORMS:
    trim_dir(os.path.join(dst_root, p, "node_modules"))

if os.path.isdir(ZOD_SRC):
    for cur, _dirs, files in os.walk(ZOD_SRC):
        for name in files:
            try:
                removed_bytes += os.path.getsize(os.path.join(cur, name))
            except OSError:
                pass
    shutil.rmtree(ZOD_SRC, ignore_errors=True)
    removed_count += 1

print("  [trim] removed %d dev-only files/dirs, %.1f MB" % (
    removed_count, removed_bytes / 1024 / 1024))
