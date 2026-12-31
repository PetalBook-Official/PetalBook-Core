// @vitest-environment node
import * as OpenCC from 'opencc-js/cn2t'
import { describe, expect, it } from 'vitest'
import { converter, leftovers, parseWords, toTaiwan, words } from './convert.ts'

describe('the word list', () => {
  it('says what it holds, and refuses a line that is wrong or listed twice', () => {
    expect([...parseWords('# note\n\n文件 = 檔案 # a file\n分支\n_列 = _欄\nundo: 撤销 = 復原')]).toEqual([
      ['文件', '檔案'],
      ['分支', '分支'],
      [' 列', ' 欄'],
      ['undo: 撤销', '復原'],
    ])
    expect(() => parseWords('文件 = 檔案 = 文件')).toThrow('words.txt:1')
    expect(() => parseWords('文件 =')).toThrow('words.txt:1')
    expect(() => parseWords('文件 = 檔案\n文件 = 文件')).toThrow('words.txt:2')
  })

  it('leaves no Simplified character in what it writes', () => {
    const traditional = OpenCC.Converter({ from: 'cn', to: 'tw' })
    // Where OpenCC has another form: the list writes 台, 游標, 儀表板, 獲准, 公布 and 分布.
    const same = (s: string) =>
      [...'臺台遊游錶表準准佈布'].reduce((t, c, i, all) => (i % 2 ? t : t.replaceAll(c, all[i + 1]!)), s)
    for (const [from, to] of words) if (from !== '简体中文') expect(same(traditional(to))).toBe(same(to))
  })
})

describe('the wording of Taiwan', () => {
  it.each([
    ['设置', '設定'],
    ['文件夹中的文件和文档', '資料夾中的檔案和文件'],
    ['登录账号', '登入帳號'],
    ['默认链接', '預設連結'],
    ['搜索视频', '搜尋影片'],
    ['服务器上的仓库和分支', '伺服器上的儲存庫和分支'],
    ['从剪贴板粘贴', '從剪貼簿貼上'],
    ['屏幕上的字体', '螢幕上的字型'],
    ['放入中转站', '放入中轉站'],
    ['支持的软件', '支援的軟體'],
    ['错误信息', '錯誤資訊'],
    ['垃圾信息', '垃圾訊息'],
    // One word, two senses.
    ['通过邮件邀请', '透過郵件邀請'],
    ['验证未通过', '驗證未通過'],
    ['从回收站恢复', '從資源回收筒還原'],
    ['删除后无法恢复', '刪除後無法復原'],
    ['恢复连接后自动发送', '恢復連線後自動傳送'],
    ['按姓名搜索', '依姓名搜尋'],
    ['按 Esc 关闭，点按「新建」', '按 Esc 關閉，點按「新增」'],
    ['删除这一行', '刪除這一列'],
    ['每行一个选项', '每行一個選項'],
    ['排列和列表', '排列和清單'],
    ['退出登录', '登出'],
    ['邮箱地址和仓库地址', '電子郵件地址和儲存庫網址'],
    // A longer word than the one listed.
    ['全屏幕', '全螢幕'],
    ['连接已断开', '連線已中斷'],
    ['用户断开了连接', '使用者中斷了連線'],
    ['粘贴并匹配样式', '貼上並符合樣式'],
    ['文件夹名称不能使用', '資料夾名稱不能使用'],
    ['无法连接更新服务器', '無法連線至更新伺服器'],
    ['由更新版本的应用保存', '由較新版本的應用程式儲存'],
    // An app is ended, a page or a space is left.
    ['退出 PetalBook', '結束 PetalBook'],
    ['退出应用', '結束應用程式'],
    ['退出空间', '離開空間'],
    // What is brought back, and what goes on again by itself.
    ['恢复为一个新页面', '還原為一個新頁面'],
    ['同步已恢复', '同步已恢復'],
    ['连接已恢复', '連線已恢復'],
  ])('%s: %s', (simplified, taiwan) => expect(toTaiwan(simplified)).toBe(taiwan))

  it('chooses the right one of the characters that Simplified Chinese has merged', () => {
    const cases: [string, string][] = [
      ['三天后，后台，皇后', '三天後，後台，皇后'],
      ['这里，公里', '這裡，公里'],
      ['只有一只', '只有一隻'],
      ['页面，表面', '頁面，表面'],
      ['发送，头发', '傳送，頭髮'],
      ['若干，干净，树干', '若干，乾淨，樹幹'],
      ['这台设备，平台', '這台裝置，平台'],
      ['复制，回复，恢复正常', '複製，回覆，恢復正常'],
      ['系统，关系，联系', '系統，關係，聯絡'],
      ['日历，远端的历史', '行事曆，遠端的歷史記錄'],
      ['标志，日志', '標誌，日誌'],
      ['一周，周围', '一週，周圍'],
      ['准备，批准', '準備，核准'],
      ['冲突，词汇', '衝突，詞彙'],
      ['占用，注册，备注', '佔用，註冊，備註'],
      ['范围，剩余，云端', '範圍，剩餘，雲端'],
      ['谷雨，山谷', '穀雨，山谷'],
      ['签名，标签', '簽章，標籤'],
      ['限制，制作', '限制，製作'],
      ['尽快，尽头', '盡快，盡頭'],
      ['采用，向导，松开', '採用，精靈，鬆開'],
      ['合并，并列，并且', '合併，並列，並且'],
    ]
    expect(cases.map(([from]) => toTaiwan(from))).toEqual(cases.map(([, to]) => to))
  })

  it('writes the quotation marks of Taiwan and spares an apostrophe', () => {
    expect(toTaiwan('“设置”里的‘安全’，it’s，「首页」')).toBe('「設定」裡的『安全』，it’s，「首頁」')
  })
})

it('takes the longest word, and the word of a key only under that key', () => {
  const convert = converter(parseWords('文件 = 檔案\n文件夹 = 資料夾\nundo: 撤销 = 復原\n撤销 = 撤銷'))
  expect(convert('文件夹、文件')).toBe('資料夾、檔案')
  expect(convert('撤销', 'undo')).toBe('復原')
  expect(convert('撤销', 'revoke')).toBe('撤銷')
  expect(convert('撤销授权', 'undo')).toBe('撤銷授權')
})

it('points out a word of the mainland that the list does not decide', () => {
  const left: string[] = []
  const convert = converter(parseWords('软件 = 軟體'), (piece) => left.push(...leftovers(piece).map((l) => l.word)))
  convert('软件和硬盘')
  expect(left).toEqual(['硬盤'])
})
