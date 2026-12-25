// 适配器契约回归测试（对齐运行时 LlmAdapter 接口，rc.2 起逐版补）
// 根因一：源码仓的 LlmAdapter 已把 prepareCall 重构进服务层，而运行时（0.1.1-rc.2）
// 的主分发路径 llm.stream/llm.prepareCall 都先调 adapter.prepareCall(provider, model, signal)
// 拿 {model, stream}——适配器缺它时注册/目录/菜单全部正常，真实发对话才报
// `registration.adapter.prepareCall is not a function`。
// 根因二（rc.4）：LlmAdapter 新增 imageRequestPricing/imageRequestTarget，token meter
// 每次 measure 都无条件调前者；适配器是对象字面量不继承基类，缺方法时切模型压缩报
// `adapter.imageRequestPricing is not a function`（MODEL_SWITCH_COMPACTION_FAILED）。
const fs = require('fs')
let passed = 0, failed = 0
const t = (name, cond) => { cond ? passed++ : (failed++, console.log('  FAIL:', name)) }

const src = fs.readFileSync(__dirname + '/../src/index.js', 'utf8')

// T1: 适配器必须实现运行时 LlmAdapter 全部方法（含 prepareCall / 图片契约）
{
  const methods = ['providerInfo', 'providerRetryPolicy', 'imageRequestPricing', 'imageRequestTarget', 'listModels', 'resolveModel', 'prepareCall', 'stream']
  for (const m of methods) t('T1 适配器实现 ' + m, new RegExp('\\b' + m + '\\s*\\(').test(src))
}

// T2: prepareCall 绑定快照（准备时刻的 pullConfig() 一份），dispatch 走同一代配置
{
  const seg = src.slice(src.indexOf('prepareCall(provider'), src.indexOf('stream(options) {'))
  t('T2a prepareCall 捕获快照', seg.includes('const snapshot = pullConfig()'))
  t('T2b 元数据出自同一快照', seg.includes('resolveModelWith(snapshot'))
  t('T2c stream 绑定快照组配置', seg.includes('streamGroup(cfg, options)'))
}

// T3: 与实际运行时 d.ts 的契约同步（找到安装的 dsh-llm 才检查，找不到则跳过）
// 注意：rc.2 的声明是 `interface LlmAdapter`，rc.4 起只剩 `abstract class LlmAdapter`。
// 旧版只切 interface 段，rc.4 下切片为空，T3 一条断言都没跑就算「通过」。
{
  let dts = null
  const candidates = [
    '/home/arcaneorion/AI/Agent-workerspace/pnpm-packages/node_modules/.pnpm',
  ]
  for (const base of candidates) {
    if (!fs.existsSync(base)) continue
    const hit = fs.readdirSync(base).find((d) => d.startsWith('@deepseek-ai+dsh-llm@'))
    if (hit) { dts = fs.readFileSync(base + '/' + hit + '/node_modules/@deepseek-ai/dsh-llm/lib/types/index.d.ts', 'utf8'); break }
  }
  if (dts === null) {
    console.log('  SKIP: T3 未找到安装的 dsh-llm 类型定义')
  } else {
    // 两种声明形态都认：`interface LlmAdapter {` / `abstract class LlmAdapter {`。
    const hit = /(?:export\s+)?(?:declare\s+)?(?:abstract\s+class|interface)\s+LlmAdapter\b[^{]*\{/.exec(dts)
    t('T3a 找到 LlmAdapter 声明', hit !== null)
    let required = []
    if (hit !== null) {
      // 从声明左花括号起做括号配对，切出类体（doc 注释里的括号不影响配对）。
      let depth = 1
      let i = hit.index + hit[0].length
      while (i < dts.length && depth > 0) {
        if (dts[i] === '{') depth += 1
        else if (dts[i] === '}') depth -= 1
        i += 1
      }
      const body = dts.slice(hit.index + hit[0].length, i - 1)
      required = [...body.matchAll(/^ {4}(?:abstract\s+)?(?:async\s+)?(\w+)\([^\n]*;[ \t]*$/gm)].map((m) => m[1])
    }
    t('T3b 解析出契约方法（≥6，防止解析失败时空转）', required.length >= 6)
    for (const m of required) {
      t('T3 运行时契约方法 ' + m + ' 已实现', new RegExp('\\b' + m + '\\s*\\(').test(src))
    }
  }
}

console.log('\n' + passed + ' passed, ' + failed + ' failed')
process.exit(failed > 0 ? 1 : 0)
