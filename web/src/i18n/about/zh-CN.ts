// 设置中的「关于」。

export const aboutZhCN = {
  version: (v: string) => `版本 ${v}`,
  withBuild: (v: string, build: string) => `${v}（构建号 ${build}）`,
  buildAside: (b: string) => `（${b}）`,
  testBuild: '测试版',
  developmentBuild: '开发版',
  app: '应用版本',
  appNote: '安装在此设备上的应用。',
  web: '界面版本',
  webNote: '当前显示的页面和控件。',
  server: '服务器版本',
  serverNote: '保存空间内容的服务。',
  system: '系统',
  window: '窗口大小',
  unknownSystem: '其他',
  copy: '复制版本信息',
  copyNote: '用于报告故障，仅包含版本、系统和窗口大小。',
  copied: '版本信息已复制',
  copyFailed: '无法复制版本信息。',
}
