package export

var listZhCN = listTexts{
	codes: map[string]string{
		LackNoFiles:            "该空间被删除时，其文件已不在服务器上，因此没有可导出的文件。",
		LackRepositoryList:     "附件仓库未能完整读取，可能还有未在此列出的附件缺失。请稍后重新导出。",
		LackBucketList:         "无法读取附件存储桶中的文件列表。",
		LackRecycledRepository: "附件存放在附件仓库中；导出回收站中的空间时不会读取附件仓库。仓库地址见 REMOTE.txt。",
		LackRecycledBucket:     "该文件存放在附件存储桶中；导出回收站中的空间时不会读取存储桶。",
		LackBucket:             "附件存储桶未能提供该文件。",
		LackRepository:         "附件仓库未能提供该文件。",
		LackName:               "该文件的名称无法用于压缩包。",
		LackUnreadable:         "无法读取该文件。",
	},
	other:      "因其他原因未包含：",
	unreadable: "以下附件未能包含在内（文件无法读取，或其名称无法用于压缩包）：",
	tooLarge:   "以下附件过大，无法包含在直接下载中。在后台生成文件夹或空间的导出时会包含它们：",
}
