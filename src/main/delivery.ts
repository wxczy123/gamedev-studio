import { z } from 'zod'
import type { Delivery, LaunchTarget } from '../shared'

const caption = z.string().trim().min(1).max(500)
const path = caption.refine((value) =>
  value.split('/').every((part) => part && !part.startsWith('.') && !/[\\:\x00-\x1f]/.test(part)),
)
const schema = z.strictObject({
  version: z.literal(1),
  project: z.union([z.literal('.'), path]),
  scene: path,
  test: path.optional(),
  title: caption.max(100),
  controls: caption,
  goal: caption,
  next: caption.optional(),
})

export function deliveryInstructions(target?: LaunchTarget) {
  const example = {
    version: 1,
    project: target?.relative ?? '.',
    scene: 'main.tscn',
    title: '可玩版本名',
    controls: '实际按键和操作',
    goal: '制作人要检查的具体体验',
    next: '建议下一步',
  }
  return [
    'Studio 交付约定 v1：实际制作时复用已有项目进度文档（如 docs/game-progress.md），说明改动、实际验证和未测项，画面用 Markdown 工程图片链接。咨询或纯美术无需试玩单。',
    '每次交付可玩 Godot 版本、返修或补交入口时，最终回复末尾附一个语言标识为 gamedev-studio 的 Markdown 围栏代码块，内含一份严格 JSON，按真实文件替换示例：',
    JSON.stringify(example),
    'project 是相对本轮工作目录的 Godot 目录（自身为 .），scene 是相对该目录的真实 .tscn 或 .scn 路径。可选字段 test 只填该工程 tests 下可独立执行的 headless .gd 相对路径。用 / 分隔，不填命令。',
  ].join('\n')
}

export function validateDelivery(delivery: Delivery, target?: LaunchTarget, locked?: string) {
  if (!target || (locked && target.id !== locked) || target.relative !== delivery.project)
    throw Error('交付工程与当前试玩目标不一致，请核对工程副本。')
  if (!target.scenes.includes(delivery.scene)) throw Error('工程中找不到交付场景 ' + delivery.scene)
  if (delivery.test && !target.tests.includes(delivery.test))
    throw Error('未识别交付的独立测试 ' + delivery.test)
}

export function readDelivery(
  text: string,
  target?: LaunchTarget,
  locked?: string,
): Delivery | undefined {
  if (!/^```gamedev-studio\b/m.test(text)) return
  const blocks = [...text.matchAll(/^```gamedev-studio[ \t]*\r?\n([\s\S]*?)^```[ \t]*\r?$/gm)]
  if (blocks.length !== 1 || blocks[0][1].length > 10000) throw Error('需要一份完整的 Studio 试玩单。')
  let parsed
  try {
    parsed = schema.parse(JSON.parse(blocks[0][1]))
  } catch {
    throw Error('试玩单格式无效，请检查版本、必填项和相对路径。')
  }
  validateDelivery(parsed, target, locked)
  return parsed
}
