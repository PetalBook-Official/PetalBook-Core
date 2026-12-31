// Written from zh-CN.ts by web/dev/zhTw of PetalBook Core: change that file or words.txt there, and run it again.

// The words of the bar at the bottom of a phone and of its page "Me".
export const navZhTW = {
  label: '主導覽',
  readOnly: '你在此空間中僅有閱讀權限。',
  noSpace: '請先建立空間。',
  needAccount: '通知功能需要帳號。',
  notInView: '檢視他人期間不顯示通知。',
  create: {
    label: '新增內容',
    page: '頁面',
    pageIn: (where: string) => `新增於「${where}」`,
    noteIn: (inbox: string) => `存入「${inbox}」`,
  },
  places: '快速入口',
  appearance: '外觀',
  moreLinks: '更多連結',
  allLinks: (n: number) => `檢視全部 ${n} 個連結`,
}
