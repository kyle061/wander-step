package detail

import "strings"

type MythStory struct {
	Title      string   `json:"title"`
	Era        string   `json:"era"`
	Characters []string `json:"characters"`
	Summary    string   `json:"summary"`
}

type MythSection struct {
	HasMyths     bool        `json:"hasMyths"`
	SectionTitle string      `json:"sectionTitle"`
	Stories      []MythStory `json:"stories"`
}

type curatedMythEntry struct {
	keywords []string
	stories  []MythStory
}

// Curated Chinese scenic spot myths, folklore & classic historical legends.
var curatedChineseMyths = []curatedMythEntry{
	{
		keywords: []string{"西湖", "断桥", "雷峰塔", "白堤", "长桥", "苏堤", "三潭印月", "平湖秋月", "花港观鱼"},
		stories: []MythStory{
			{
				Title:      "白蛇传 · 断桥借伞与水漫金山",
				Era:        "中国四大民间传说 · 宋代流传",
				Characters: []string{"白娘子（白素贞）", "许仙", "小青", "法海"},
				Summary:    "修炼千年的白蛇白素贞与青蛇小青幻化人形游历西湖，清明细雨中在断桥与书生许仙借伞结缘，二人结为夫妻悬壶济世。金山寺法海和尚执意拆散人妖姻缘，引出盗仙草、水漫金山与断桥重逢的动人篇章，白素贞被镇压雷峰塔下，最终因真情与小青苦修破塔重圆。",
			},
			{
				Title:      "梁山伯与祝英台 · 长桥十八相送",
				Era:        "东晋民间传说 · 万松书院与长桥",
				Characters: []string{"梁山伯", "祝英台"},
				Summary:    "女扮男装的祝英台在杭州万松书院求学三年，与同窗梁山伯情同手足。分别之时二人沿西湖长桥相送，依依惜别来回十八次，因此民间流传「长桥不长，情意绵长」。后二人因门第受阻双双化蝶比翼双飞，成为西湖最具浪漫色彩的爱情传说。",
			},
			{
				Title:      "明珠化西湖 · 金龙玉凤传说",
				Era:        "江南古代创世神话",
				Characters: []string{"玉龙", "金凤", "西王母"},
				Summary:    "相传银河东岸的玉龙与金凤在仙岛联手琢磨出一颗璀璨明珠，照亮世间万物。西王母心生贪念派天兵强夺，争抢间明珠自九天坠落江南化作碧波浩渺的西湖，玉龙与金凤化作玉皇山与凤凰山，永世守望在湖畔。",
			},
		},
	},
	{
		keywords: []string{"灵隐寺", "飞来峰", "永福寺", "北高峰"},
		stories: []MythStory{
			{
				Title:      "济公活佛 · 运木古井与飞来峰传说",
				Era:        "南宋民间传说",
				Characters: []string{"济公（道济禅师）", "灵隐方丈"},
				Summary:    "南宋高僧道济曾在灵隐寺出家，世称「济公活佛」。相传灵隐寺大殿失火重建缺木，济公施法从四川运来巨木，自寺内古井中源源不断拉出；另传飞来峰本为天竺灵鹫山一峰，济公预知山峰将飞落压毁村庄，抢亲引村民出逃救下全村百姓。",
			},
		},
	},
	{
		keywords: []string{"岳王庙", "岳飞墓", "栖霞岭"},
		stories: []MythStory{
			{
				Title:      "岳母刺字 · 精忠报国",
				Era:        "南宋历史传奇",
				Characters: []string{"岳飞", "岳母"},
				Summary:    "北宋末年金兵南侵，岳母姚氏在岳飞背上亲手刺下「尽忠报国」四字，嘱其矢志抗金。岳飞率岳家军百战百胜却惨遭秦桧以「莫须有」罪名陷害于风波亭。后人在西湖栖霞岭建岳王庙并铸秦桧跪像，寄托「青山有幸埋忠骨」的千古浩气。",
			},
		},
	},
	{
		keywords: []string{"长城", "八达岭", "慕田峪", "山海关", "嘉峪关"},
		stories: []MythStory{
			{
				Title:      "孟姜女哭长城",
				Era:        "中国四大民间传说 · 秦代",
				Characters: []string{"孟姜女", "范喜良"},
				Summary:    "秦代男子范喜良新婚仅三日便被征召修筑万里长城，劳累致死并葬于城墙之下。妻子孟姜女千里迢迢寻夫送寒衣，闻噩耗后在长城脚下放声痛哭三日三夜，感天动地，竟将八百里长城哭塌一角，露出了丈夫遗骨。",
			},
		},
	},
	{
		keywords: []string{"泰山", "岱庙", "玉皇顶", "南天门"},
		stories: []MythStory{
			{
				Title:      "碧霞元君与泰山石敢当",
				Era:        "道教神话与民间信仰",
				Characters: []string{"碧霞元君（泰山奶奶）", "石敢当", "东岳大帝"},
				Summary:    "泰山自古被尊为「五岳独尊」，相传东岳大帝掌管人间福禄，泰山奶奶碧霞元君端坐山巅护佑苍生平安。山下流传「泰山石敢当」勇斗妖邪的神话，民间遂以刻有「泰山石敢当」的泰山灵石镇宅避邪，延续千年。",
			},
		},
	},
	{
		keywords: []string{"黄山", "光明顶", "迎客松", "莲花峰", "天都峰"},
		stories: []MythStory{
			{
				Title:      "轩辕黄帝炼丹飞升",
				Era:        "上古道教神话 · 唐代改名黄山",
				Characters: []string{"轩辕黄帝", "容成子", "浮丘公"},
				Summary:    "黄山古称黟山，相传华夏始祖轩辕黄帝曾携仙人容成子、浮丘公隐居于此，采灵芝、引温泉、架炉炼九转仙丹。丹成之日黄帝于丹井沐浴返老还童，驾龙白日飞升。唐玄宗深信此说，遂下诏改黟山为「黄山」。",
			},
		},
	},
	{
		keywords: []string{"蓬莱阁", "八仙过海", "三仙山"},
		stories: []MythStory{
			{
				Title:      "八仙过海 · 各显神通",
				Era:        "道教神话 · 宋元明清流传",
				Characters: []string{"吕洞宾", "铁拐李", "汉钟离", "何仙姑", "张果老", "蓝采和", "韩湘子", "曹国舅"},
				Summary:    "八位神仙在蓬莱阁畅饮醉酒后欲渡东海赴蟠桃盛会，吕洞宾提议不乘舟楫，各自抛出法宝踏浪而行——铁拐李掷葫芦、何仙姑抛荷花、张果老骑纸驴，惊动东海龙王引发龙宫大战，留下了「八仙过海，各显神通」的千古佳话。",
			},
		},
	},
	{
		keywords: []string{"华山", "西岳", "沉香", "莲花峰"},
		stories: []MythStory{
			{
				Title:      "宝莲灯 · 沉香劈山救母",
				Era:        "汉唐民间神话",
				Characters: []string{"沉香", "三圣母", "二郎神杨戬", "刘彦昌"},
				Summary:    "华山三圣母与凡人书生刘彦昌相爱生子沉香，触犯天条被兄长二郎神镇压在华山莲花峰下。沉香长大后寻仙学艺，得霹雳神斧与宝莲灯相助，力战天兵，一斧劈开华山巨石救出母亲，至今华山仍留有「斧劈石」遗迹。",
			},
		},
	},
	{
		keywords: []string{"峨眉山", "金顶", "报国寺", "清音阁"},
		stories: []MythStory{
			{
				Title:      "普贤道场与白蛇修仙",
				Era:        "佛教名山传说与民间神话",
				Characters: []string{"普贤菩萨", "白素贞", "南极仙翁"},
				Summary:    "峨眉山被奉为普贤菩萨应化道场，金顶常现奇绝「佛光」。民间神话《白蛇传》亦相传白素贞曾于峨眉山仙洞采天地灵气苦修千年，得南极仙翁点化方下山游历西湖报恩，令峨眉云海更添几分仙侠意境。",
			},
		},
	},
	{
		keywords: []string{"黄鹤楼"},
		stories: []MythStory{
			{
				Title:      "辛氏酒楼与仙人驾鹤飞升",
				Era:        "魏晋南北朝至唐代仙话",
				Characters: []string{"子安 / 吕洞宾", "辛氏"},
				Summary:    "相传昔日蛇山脚下辛氏开酒肆，一位道人常来赊酒而辛氏从不索钱。临别时道人以橘皮在壁上画了一只黄鹤，客来拍手黄鹤便翩翩起舞，酒楼因此兴旺十年。十年后道人重返吹笛，壁上黄鹤跃下，载着仙人乘云飞去，后人遂筑黄鹤楼纪念。",
			},
		},
	},
	{
		keywords: []string{"岳阳楼", "洞庭湖", "君山"},
		stories: []MythStory{
			{
				Title:      "吕洞宾三醉岳阳楼 & 柳毅传书",
				Era:        "唐代传奇与道教神话",
				Characters: []string{"吕洞宾", "柳毅", "洞庭龙女"},
				Summary:    "洞庭湖流传着《柳毅传书》的绝美神话：落第书生柳毅仗义为受虐的洞庭龙女千里传书至龙宫，助其脱困终结良缘。此外八仙吕洞宾亦留下「三醉岳阳人不识，朗吟飞过洞庭湖」的潇洒仙踪。",
			},
		},
	},
	{
		keywords: []string{"滕王阁"},
		stories: []MythStory{
			{
				Title:      "马当神风送王勃",
				Era:        "初唐传奇故事",
				Characters: []string{"王勃", "中源水君", "阎伯屿"},
				Summary:    "相传少年才子王勃赴交趾探父途经马当山，梦中得水神指点借来一夜神风，原本七百里水路竟一帆风顺抵达南昌，正好赶上重阳盛宴，当场挥毫写就千古绝唱《滕王阁序》，留下了「时来风送滕王阁」的佳话。",
			},
		},
	},
	{
		keywords: []string{"敦煌", "莫高窟", "鸣沙山", "月牙泉"},
		stories: []MythStory{
			{
				Title:      "九色鹿本生故事与飞天仙女",
				Era:        "北魏壁画神话（第257窟）",
				Characters: []string{"九色鹿", "溺水人", "飞天"},
				Summary:    "莫高窟第257窟绘有脍炙人口的《鹿王本生图》：身披九色神光的鹿王舍身救起溺水人，溺水人却贪图重赏告密引国王围猎，九色鹿口吐人言揭露背信弃义，国王深受感化下诏永禁猎鹿。壁画中凌空散花的飞天亦是丝路最瑰丽的神话意象。",
			},
		},
	},
	{
		keywords: []string{"象鼻山", "漓江", "桂林", "阳朔"},
		stories: []MythStory{
			{
				Title:      "普贤神象驻漓江 & 刘三姐歌仙传说",
				Era:        "壮族与桂林民间神话",
				Characters: []string{"天界神象", "刘三姐"},
				Summary:    "相传天帝坐骑神象随仙阵南巡，留恋桂林山水之美并暗助百姓耕作，因留恋人间在漓江畔饮水时被天剑点化为巍峨的象鼻山。漓江两岸更流传壮族歌仙刘三姐以天籁山歌智斗财主、传唱自由与爱情的动人故事。",
			},
		},
	},
	{
		keywords: []string{"武当山", "金顶", "紫霄宫"},
		stories: []MythStory{
			{
				Title:      "真武大帝铁杵磨针与张三丰创太极",
				Era:        "道教神话与武林传奇",
				Characters: []string{"真武大帝（玄武）", "紫气元君", "张三丰"},
				Summary:    "相传净乐国太子入武当山修道四十二年，一度心生退意下山，见老妪于溪畔磨铁杵成针，恍然顿悟重返山巅终成真武大帝。元明之际道士张三丰隐居武当，观鹊蛇相斗悟出以柔克刚的太极拳法，成就一代武学宗师传奇。",
			},
		},
	},
	{
		keywords: []string{"普陀山", "南海观音", "普济寺"},
		stories: []MythStory{
			{
				Title:      "不肯去观音院传说",
				Era:        "唐代佛教灵迹传说",
				Characters: []string{"慧锷禅师", "观世音菩萨"},
				Summary:    "唐大中年间，日本僧人慧锷从五台山请得观音圣像乘船东渡，航至舟山莲花洋时海面忽现铁莲花阻航，船只三日不能前行。慧锷虔诚祈祷后明白菩萨愿留此地普度众生，遂在普陀山紫竹林旁建「不肯去观音院」，普陀山由此成为海天佛国。",
			},
		},
	},
	{
		keywords: []string{"庐山", "仙人洞", "五老峰", "三叠泉"},
		stories: []MythStory{
			{
				Title:      "匡俗结庐成仙与吕洞宾仙人洞",
				Era:        "周代仙话与道教传说",
				Characters: []string{"匡俗（匡裕）", "吕洞宾"},
				Summary:    "相传殷周之际高士匡俗兄弟七人结草庐隐居山中修道，后羽化登仙，空留仙庐，皇帝寻访不得遂封此山为「庐山」。锦绣谷深处的仙人洞相传是纯阳祖师吕洞宾炼丹试剑、修成正果之处。",
			},
		},
	},
	{
		keywords: []string{"武侯祠", "锦里", "青城山", "都江堰"},
		stories: []MythStory{
			{
				Title:      "诸葛亮羽扇纶巾与李冰降龙治水",
				Era:        "秦汉三国传奇与神话",
				Characters: []string{"诸葛亮", "刘备", "李冰", "二郎神"},
				Summary:    "成都武侯祠是中国唯一君臣合祀祠庙，承载着三顾茅庐、草船借箭、木牛流马等家喻户晓的三国传奇；而川西都江堰与青城山则流传秦代蜀郡守李冰与二郎神锁孽龙于伏龙观下、凿离堆化旱涝为「天府之国」的神话故事。",
			},
		},
	},
	{
		keywords: []string{"故宫", "紫禁城", "颐和园", "天坛", "圆明园"},
		stories: []MythStory{
			{
				Title:      "紫禁城九千九百九十九间半与角楼传说",
				Era:        "明代民间建筑传说",
				Characters: []string{"明成祖朱棣", "鲁班仙师"},
				Summary:    "相传明代营建紫禁城时原本欲造一万间宫室，工匠梦中得天帝警示「天宫一万间，人间不可逾越」，遂改为九千九百九十九间半。而造型精巧的故宫角楼，更传说是由鲁班仙师化作卖蝈蝈笼的老翁点拨工匠才得以建成。",
			},
		},
	},
	{
		keywords: []string{"大明湖", "趵突泉", "千佛山"},
		stories: []MythStory{
			{
				Title:      "舜帝耕历山与趵突泉双龙涌水",
				Era:        "上古传说与泉城民俗",
				Characters: []string{"虞舜", "娥皇", "女英"},
				Summary:    "相传上古明君虞舜曾躬耕于济南历山（今千佛山）下，孝行感动天地，引来大象助耕、群鸟除草；而「天下第一泉」趵突泉则相传为东海龙王感应舜帝德政，遣神泉涌出济世润泽齐鲁大地。",
			},
		},
	},
	{
		keywords: []string{"夫子庙", "秦淮河", "乌衣巷", "玄武湖"},
		stories: []MythStory{
			{
				Title:      "秦始皇凿方山泄王气与玄武黑龙",
				Era:        "秦汉六朝金陵传说",
				Characters: []string{"秦始皇", "黑龙（玄武）"},
				Summary:    "相传秦始皇巡游金陵见紫金山龙蟠虎踞，恐后世出天子，遂命人凿开方山引淮水入城冲断龙脉，形成十里秦淮；南朝宋元嘉年间湖中相传现身黑龙，遂改称「玄武湖」，成就六朝烟水传奇。",
			},
		},
	},
	{
		keywords: []string{"大雁塔", "兵马俑", "华清宫", "骊山"},
		stories: []MythStory{
			{
				Title:      "玄奘埋雁建塔与长恨歌传奇",
				Era:        "盛唐历史与佛教传说",
				Characters: []string{"玄奘法师", "唐玄宗", "杨贵妃"},
				Summary:    "长安大雁塔与玄奘法师西行取经一脉相承，其名源自印度大乘佛教「雁落舍身」的慈悲传说，塔内珍藏西天取回的经卷佛像；骊山脚下的华清宫则见证了唐明皇与杨贵妃「在天愿作比翼鸟」的千古长恨传奇。",
			},
		},
	},
	{
		keywords: []string{"鼓浪屿", "日光岩", "南普陀"},
		stories: []MythStory{
			{
				Title:      "郑成功水操台与白鹭仙女岛",
				Era:        "明末清初闽南传说",
				Characters: []string{"郑成功", "白鹭仙子"},
				Summary:    "厦门素称「鹭岛」，相传古时白鹭仙子驱散盘踞海岛的恶蛟化作群鹭栖息于此；鼓浪屿日光岩则留有民族英雄郑成功屯兵操练水师、望海誓师收复台湾的豪迈传奇与「龙头山寨」古迹。",
			},
		},
	},
}

func MatchCuratedMyths(name, city string) []MythStory {
	combined := name + " " + city
	for _, entry := range curatedChineseMyths {
		for _, kw := range entry.keywords {
			if strings.Contains(name, kw) || (len([]rune(kw)) >= 3 && strings.Contains(combined, kw)) {
				return entry.stories
			}
		}
	}
	return nil
}
