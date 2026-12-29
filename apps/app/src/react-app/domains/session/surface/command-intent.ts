type Label = readonly [running: string, complete: string]

const tests = ["正在运行测试", "已运行测试"] as const
const checks = ["正在运行项目检查", "已运行项目检查"] as const
const build = ["正在构建项目", "已完成构建"] as const
const lint = ["正在检查代码风格", "已检查代码风格"] as const
const types = ["正在检查类型", "已检查类型"] as const
const status = ["正在检查仓库状态", "已检查仓库状态"] as const
const changes = ["正在查看更改", "已查看更改"] as const
const history = ["正在查看提交历史", "已查看提交历史"] as const
const list = ["正在列出文件", "已列出文件"] as const
const find = ["正在查找文件", "已查找文件"] as const
const read = ["正在读取文件", "已读取文件"] as const
const search = ["正在搜索代码", "已搜索代码"] as const
const script = ["正在运行脚本", "已运行脚本"] as const
const wrote = ["正在写入文件", "已写入文件"] as const
const install = ["正在安装依赖", "已安装依赖"] as const
const inspect = ["正在检查文件", "已检查文件"] as const
const repository = ["正在检查仓库", "已检查仓库"] as const

const projectTasks = new Map<string, Label>([
  ["test", tests], ["check", checks], ["build", build], ["lint", lint],
  ["typecheck", types], ["type-check", types], ["check:types", types],
  ["test:unit", ["正在运行单元测试", "已运行单元测试"]],
  ["test:integration", ["正在运行集成测试", "已运行集成测试"]],
  ["test:e2e", ["正在运行端到端测试", "已运行端到端测试"]],
  ["install", install], ["i", install], ["ci", install], ["add", install],
  ["dev", ["正在启动项目", "已启动项目"]], ["start", ["正在启动项目", "已启动项目"]],
])
const packageCommands = /^(?:exec|dlx|x|create|init|publish|link|why|list|ls|outdated|config|store|cache|login|whoami|version|help|-[\w-]*)$/

const SUITE_LABELS: Record<string, string> = {
  unit: "单元",
  integration: "集成",
  "end-to-end": "端到端",
  smoke: "冒烟",
  regression: "回归",
  focused: "专项",
  targeted: "定向",
}

function descriptionLabel(description: string): Label | undefined {
  const text = description.trim().toLowerCase().replace(/\.$/, "")
  const suite = /^(?:run|running) (?:the )?(unit|integration|end-to-end|smoke|regression|focused|targeted) tests(?: suite)?$/.exec(text)?.[1]
  if (suite) {
    const label = SUITE_LABELS[suite] ?? suite
    return [`正在运行${label}测试`, `已运行${label}测试`]
  }
  if (/^check (?:the )?(?:repo|repository|working tree) (?:status|state)$/.test(text)) return status
  if (/^review (?:the )?(?:staged|unstaged) changes$/.test(text)) {
    return text.includes("unstaged")
      ? ["正在查看未暂存更改", "已查看未暂存更改"]
      : ["正在查看已暂存更改", "已查看已暂存更改"]
  }
  if (/^(?:inspect|read|review) (?:the )?(?:package manifest|project configuration)$/.test(text)) {
    return text.endsWith("package manifest")
      ? ["正在检查包清单", "已检查包清单"]
      : ["正在检查项目配置", "已检查项目配置"]
  }
  if (/^search (?:the )?(?:code|codebase|source code) for tests$/.test(text)) return ["正在搜索测试", "已搜索测试"]
  return undefined
}

const commands: ReadonlyArray<readonly [RegExp, Label]> = [
  [/^git\s+status(?=$|[\s;&|<>])/, status],
  [/^git\s+diff\s+(?:--staged|--cached)(?=\s|$)/, ["正在查看已暂存更改", "已查看已暂存更改"]],
  [/^git\s+diff(?=$|[\s;&|<>])/, changes],
  [/^git\s+(?:log|reflog)(?=$|[\s;&|<>])/, history],
  [/^git\s+show(?=$|[\s;&|<>])/, ["正在检查提交", "已检查提交"]],
  [/^git\s+branch(?=$|[\s;&|<>])/, ["正在检查分支", "已检查分支"]],
  [/^git\s+ls-files(?=$|[\s;&|<>])/, ["正在列出跟踪的文件", "已列出跟踪的文件"]],
  [/^git\s+commit(?=$|[\s;&|<>])/, ["正在提交更改", "已提交更改"]],
  [/^git\s+add(?=$|[\s;&|<>])/, ["正在暂存更改", "已暂存更改"]],
  [/^git\s+push(?=$|[\s;&|<>])/, ["正在推送更改", "已推送更改"]],
  [/^git\s+(?:fetch|pull)(?=$|[\s;&|<>])/, ["正在拉取更新", "已拉取更新"]],
  [/^git\s+(?:switch|checkout|worktree)(?=$|[\s;&|<>])/, ["正在切换分支", "已切换分支"]],
  [/^git\s+(?:rebase|merge|cherry-pick|reset|restore|revert)(?=$|[\s;&|<>])/, ["正在更新分支", "已更新分支"]],
  [/^git\s+stash(?=$|[\s;&|<>])/, ["正在暂存更改", "已暂存更改"]],
  [/^git\s+(?:rev-parse|rev-list|ls-tree|ls-remote|merge-base|remote|config|describe|cat-file|blame|tag|check-ignore)(?=$|[\s;&|<>])/, repository],
  [/^gh\s+pr\s+create(?=$|[\s;&|<>])/, ["正在创建 Pull Request", "已创建 Pull Request"]],
  [/^gh\s+pr\s+merge(?=$|[\s;&|<>])/, ["正在合并 Pull Request", "已合并 Pull Request"]],
  [/^gh\s+(?:pr\s+checks|run|workflow)(?=$|[\s;&|<>])/, ["正在查看自动化检查", "已查看自动化检查"]],
  [/^gh\s+pr(?=$|[\s;&|<>])/, ["正在查看 Pull Request", "已查看 Pull Request"]],
  [/^gh\s+issue(?=$|[\s;&|<>])/, ["正在查看 Issue", "已查看 Issue"]],
  [/^gh(?=$|[\s;&|<>])/, ["正在查看 GitHub", "已查看 GitHub"]],
  [/^(?:cat|tee)\b[^|;&\n]*(?:>|<<)/, wrote],
  [/^(?:echo|printf)\b[^|;&\n]*>>?[\t ]*[^\s&]/, wrote],
  [/^sed\s+-i(?=$|[\s'"])/, ["正在编辑文件", "已编辑文件"]],
  [/^(?:git\s+grep|rg|grep|ag|ack)(?=$|[\s;&|<>])/, search],
  [/^(?:find|fd)(?=$|[\s;&|<>])/, find],
  [/^(?:ls|tree)(?=$|[\s;&|<>])/, list],
  [/^(?:cat|head|tail|less|more|nl|bat|sed\s+-n)(?=$|[\s;&|<>])/, read],
  [/^pwd(?=$|[\s;&|<>])/, ["正在检查当前文件夹", "已检查当前文件夹"]],
  [/^(?:stat|file|wc|du|test|\[)(?=$|[\s;&|<>])/, inspect],
  [/^(?:diff|cmp)(?=$|[\s;&|<>])/, ["正在比较文件", "已比较文件"]],
  [/^(?:(?:python3?\s+-m\s+)?pytest|(?:python3?\s+-m\s+)?unittest|vitest|jest|go\s+test|cargo\s+test|playwright\s+test|bun\s+test)(?=$|[\s;&|<>])/, tests],
  [/^(?:node|tsx)\b[^|;&\n]*\s--test(?=$|[\s;&|<>])/, tests],
  [/^tsc(?=$|[\s;&|<>])/, types],
  [/^(?:eslint|biome\s+lint|ruff\s+check)(?=$|[\s;&|<>])/, lint],
  [/^(?:go|cargo)\s+build(?=$|[\s;&|<>])/, build],
  [/^(?:pip3?|brew|cargo|gem|apt(?:-get)?)\s+(?:install|add)(?=$|[\s;&|<>])/, install],
  [/^mkdir(?=$|[\s;&|<>])/, ["正在创建文件夹", "已创建文件夹"]],
  [/^touch(?=$|[\s;&|<>])/, ["正在创建文件", "已创建文件"]],
  [/^cp(?=$|[\s;&|<>])/, ["正在复制文件", "已复制文件"]],
  [/^mv(?=$|[\s;&|<>])/, ["正在移动文件", "已移动文件"]],
  [/^(?:rm|rmdir|trash)(?=$|[\s;&|<>])/, ["正在删除文件", "已删除文件"]],
  [/^(?:tar|zip|unzip|gzip|gunzip)(?=$|[\s;&|<>])/, ["正在处理压缩包", "已处理压缩包"]],
  [/^(?:curl|wget)(?=$|[\s;&|<>])/, ["正在从网络获取", "已从网络获取"]],
  [/^sleep(?=$|[\s;&|<>])/, ["正在等待", "已等待"]],
  [/^(?:kill|pkill|killall)(?=$|[\s;&|<>])/, ["正在停止进程", "已停止进程"]],
  [/^(?:df|which|whereis|type|uname|whoami|hostname|date|uptime|ps|pgrep|lsof|top|env|printenv|sw_vers|sysctl|id)(?=$|[\s;&|<>])/, ["正在检查系统", "已检查系统"]],
  [/^(?:ssh|scp|rsync)(?=$|[\s;&|<>])/, ["正在另一台电脑上操作", "已在另一台电脑上操作"]],
  [/^(?:ffmpeg|ffprobe|sips|magick|convert|identify|montage|exiftool)(?=$|[\s;&|<>])/, ["正在处理媒体文件", "已处理媒体文件"]],
  [/^(?:sqlite3|psql|mysql|redis-cli|pscale)(?=$|[\s;&|<>])/, ["正在查询数据库", "已查询数据库"]],
  [/^(?:docker|docker-compose|podman)(?=$|[\s;&|<>])/, ["正在操作容器", "已操作容器"]],
  [/^(?:jq|yq)(?=$|[\s;&|<>])/, ["正在读取数据", "已读取数据"]],
  [/^(?:python3?|node|bun|deno|ruby|perl|php|osascript|tsx|ts-node)(?=$|[\s;&|<>])/, script],
  [/^(?:bash|sh|zsh)\s+(?!-l?c\b)\S/, script],
  [/^(?:\.{0,2}\/|~\/)?[\w.@/-]+\.(?:sh|py|mjs|cjs|js|ts|rb)(?=$|[\s;&|<>])/, script],
]

const wrappers: readonly RegExp[] = [
  /^set[\t ]+[-+][-+\w \t]*(?:&&|;|\n)\s*/,
  /^cd[\t ]+(?:"[^"\n]*"|'[^'\n]*'|[^\s;&|]+)[\t ]*(?:&&|;|\n)\s*/,
  /^(?:[A-Za-z_][A-Za-z0-9_]*=(?:"[^"\n]*"|'[^'\n]*'|\$\([^)\n]*\)|[^\s;&|]+)?(?:[\t ]*;[\t ]*|[\t ]+|\n\s*))+/,
  /^(?:env|time|sudo|exec|command|nohup|nice)[\t ]+(?:-\w+[\t ]+)*/,
  /^timeout[\t ]+\S+[\t ]+/,
  /^(?:for|while|until)\b[^\n;]*(?:;|\n)\s*do[\t \n]+/,
  /^(?:bash|sh|zsh)[\t ]+-l?c[\t ]+['"]?/,
  /^(?:\.\/)?node_modules\/\.bin\//,
  /^(?:pnpm\s+exec|npm\s+exec\s+--|bunx|npx)\s+/,
]

function commandLabel(command: string): Label | undefined {
  let body = command.trimStart()
  for (let pass = 0; pass < 8; pass++) {
    const next = wrappers.reduce((text, wrapper) => text.replace(wrapper, ""), body)
    if (next === body) break
    body = next
  }
  const task = /^(?:pnpm|npm|bun|yarn)\s+(?:(?:--filter|--dir|-C|--prefix)\s+\S+\s+|-\w+\s+)*(?:run\s+)?([\w:.-]+)(?=$|[\s;&|'"])/.exec(body)?.[1]
  if (task) {
    const label = projectTasks.get(task)
    if (label) return label
  }
  const program = body.replace(/^git\s+(?:(?:-C|-c)\s+\S+\s+|--no-[\w-]+\s+)+/, "git ")
  const known = commands.find(([pattern]) => pattern.test(program))?.[1]
  if (known) return known
  if (task && !packageCommands.test(task) && /^(?:pnpm|npm|yarn)\s|^bun\s+run\s/.test(body)) return ["正在运行项目脚本", "已运行项目脚本"]
  return undefined
}

export function commandIntent(input: unknown, running: boolean): string | null {
  if (!input || typeof input !== "object") return null
  const command = "command" in input ? input.command : undefined
  const description = "description" in input ? input.description : undefined
  const label = (typeof description === "string" && descriptionLabel(description))
    || (typeof command === "string" && commandLabel(command))
  return label ? label[running ? 0 : 1] : null
}
