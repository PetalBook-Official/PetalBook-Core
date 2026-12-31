// Written from texts_zh_cn.go by web/dev/zhTw of PetalBook Core: change that file or words.txt there, and run it again.

package export

var listZhTW = listTexts{
	codes: map[string]string{
		LackNoFiles:            "該空間被刪除時，其檔案已不在伺服器上，因此沒有可匯出的檔案。",
		LackRepositoryList:     "附件儲存庫未能完整讀取，可能還有未在此列出的附件遺漏。請稍後重新匯出。",
		LackBucketList:         "無法讀取附件儲存貯體中的檔案清單。",
		LackRecycledRepository: "附件存放在附件儲存庫中；匯出資源回收筒中的空間時不會讀取附件儲存庫。儲存庫網址見 REMOTE.txt。",
		LackRecycledBucket:     "該檔案存放在附件儲存貯體中；匯出資源回收筒中的空間時不會讀取儲存貯體。",
		LackBucket:             "附件儲存貯體未能提供該檔案。",
		LackRepository:         "附件儲存庫未能提供該檔案。",
		LackName:               "該檔案的名稱無法用於壓縮檔。",
		LackUnreadable:         "無法讀取該檔案。",
	},
	other:      "因其他原因未包含：",
	unreadable: "以下附件未能包含在內（檔案無法讀取，或其名稱無法用於壓縮檔）：",
	tooLarge:   "以下附件過大，無法包含在直接下載中。在背景產生資料夾或空間的匯出時會包含它們：",
}
