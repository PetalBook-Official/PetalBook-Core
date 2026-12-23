import type { LicensesMessages } from '../licensesTypes.ts'

export const licensesZhCN: LicensesMessages = {
  title: '开源许可',
  description: '本应用所含第三方软件与字体的版权声明和许可证全文。',
  loading: '正在加载…',
  failed: '无法加载许可清单。',
  retry: '重试',
  unlisted: '许可证未列明',
  missing: '此组件的许可证全文尚未收录。',
  within: (name) => `随 ${name} 一同分发。`,
}
