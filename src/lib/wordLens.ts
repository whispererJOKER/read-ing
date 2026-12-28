import type { EnglishLevel } from '../types';

export interface WordLensSense {
  pos: string;
  zh: string;
}

export interface WordLensEntry {
  word: string;
  phonetic?: string;
  level: EnglishLevel;
  senses: WordLensSense[];
  example?: string;
  exampleZh?: string;
  aliases?: string[];
}

export const ENGLISH_LEVEL_OPTIONS: Array<{ id: EnglishLevel; label: string; hint: string }> = [
  { id: 'a1', label: 'A1', hint: '入门 · 基础常用词' },
  { id: 'a2', label: 'A2', hint: '基础 · 日常与故事词汇' },
  { id: 'b1', label: 'B1', hint: '中级 · 独立阅读' },
  { id: 'b2', label: 'B2', hint: '中高级 · 较长文本' },
  { id: 'c1', label: 'C1', hint: '高级 · 原版文学' },
  { id: 'c2', label: 'C2', hint: '精通 · 文学与高阶词' },
];

function define(
  word: string,
  phonetic: string,
  level: EnglishLevel,
  senses: Array<[string, string]>,
  example: string,
  exampleZh: string,
  aliases: string[] = [],
): WordLensEntry {
  const entry: WordLensEntry = {
    word,
    phonetic,
    level,
    senses: senses.map(([pos, zh]) => ({ pos, zh })),
    example,
    exampleZh,
  };
  if (aliases.length > 0) entry.aliases = aliases;
  return entry;
}

export const WORD_LENS_ENTRIES: WordLensEntry[] = [
  define('letter', '/ˈletər/', 'a1', [['n.', '信；字母']], 'She found a letter inside the book.', '她在书里发现了一封信。', ['letters']),
  define('rain', '/reɪn/', 'a1', [['n.', '雨'], ['v.', '下雨']], 'The rain stopped before morning.', '雨在天亮前停了。', ['rains', 'rained', 'raining', 'rainy']),
  define('door', '/dɔːr/', 'a1', [['n.', '门']], 'He heard the door open.', '他听见门开了。', ['doors']),
  define('sea', '/siː/', 'a1', [['n.', '海，海洋']], 'The sea was gray and calm.', '大海灰蒙蒙的，十分平静。', ['seas']),
  define('book', '/bʊk/', 'a1', [['n.', '书'], ['v.', '预订']], 'This book belongs to my father.', '这本书是我父亲的。', ['books']),
  define('key', '/kiː/', 'a1', [['n.', '钥匙；关键']], 'He took the brass key from its hook.', '他从挂钩上取下黄铜钥匙。', ['keys']),
  define('coat', '/koʊt/', 'a1', [['n.', '外套，大衣']], 'She hung her wet coat by the door.', '她把湿外套挂在门边。', ['coats']),
  define('pocket', '/ˈpɑːkɪt/', 'a1', [['n.', '口袋']], 'He kept the letter in his pocket.', '他把信放在口袋里。', ['pockets']),
  define('table', '/ˈteɪbl/', 'a1', [['n.', '桌子；表格']], 'They sat at the round table.', '他们坐在圆桌旁。', ['tables']),
  define('window', '/ˈwɪndoʊ/', 'a1', [['n.', '窗，窗户']], 'A light burned in the upper window.', '楼上窗子里亮着一盏灯。', ['windows']),
  define('boat', '/boʊt/', 'a1', [['n.', '小船']], 'The fishing boat came back alone.', '渔船独自回来了。', ['boats']),
  define('hand', '/hænd/', 'a1', [['n.', '手'], ['v.', '递给']], 'He wrote her name in a careful hand.', '他用工整的字迹写下她的名字。', ['hands', 'handed', 'handing']),
  define('house', '/haʊs/', 'a1', [['n.', '房子']], 'The library was the oldest house in town.', '图书馆是镇上最老的房子。', ['houses', 'housed', 'housing']),
  define('night', '/naɪt/', 'a1', [['n.', '夜晚']], 'It rained all night.', '雨下了一整夜。', ['nights']),
  define('water', '/ˈwɔːtər/', 'a1', [['n.', '水']], 'Cold water ran down the window.', '冷水顺着窗户流下来。', ['waters', 'watered', 'watering']),
  define('word', '/wɜːrd/', 'a1', [['n.', '词，话语']], 'She read the first word aloud.', '她大声读出第一个词。', ['words']),
  define('year', '/jɪr/', 'a1', [['n.', '年']], 'He had kept the rule for forty-one years.', '这条规矩他守了四十一年。', ['years']),
  define('day', '/deɪ/', 'a1', [['n.', '天，日子']], 'It was a gray and quiet day.', '那是一个阴沉而安静的日子。', ['days']),
  define('time', '/taɪm/', 'a1', [['n.', '时间；次数']], 'It is time I taught you the rule.', '是时候教你这条规矩了。', ['times']),
  define('room', '/ruːm/', 'a1', [['n.', '房间；空间']], 'The room smelled of old paper.', '房间里有一股旧纸的味道。', ['rooms']),
  define('ship', '/ʃɪp/', 'a1', [['n.', '船，舰']], 'The ship sailed out past the shoals.', '船驶过浅滩。', ['ships']),
  define('shoe', '/ʃuː/', 'a1', [['n.', '鞋']], 'Her shoes left wet marks on the floor.', '她的鞋在地板上留下湿脚印。', ['shoes']),
  define('tea', '/tiː/', 'a1', [['n.', '茶']], 'He poured two cups of tea.', '他倒了两杯茶。', ['teas']),
  define('cup', '/kʌp/', 'a1', [['n.', '杯子；一杯']], 'She held the warm cup in both hands.', '她双手捧着温热的杯子。', ['cups']),
  define('story', '/ˈstɔːri/', 'a1', [['n.', '故事']], 'The drawer told a whole story.', '那个抽屉讲述了一个完整的故事。', ['stories']),
  define('voice', '/vɔɪs/', 'a1', [['n.', '声音，嗓音']], 'Her voice was quiet and steady.', '她的声音轻柔而平稳。', ['voices']),
  define('father', '/ˈfɑːðər/', 'a1', [['n.', '父亲']], 'It belonged to my father.', '它是我父亲的。', ['fathers']),
  define('mother', '/ˈmʌðər/', 'a1', [['n.', '母亲']], 'Her mother used to say she would be late.', '她母亲以前总说她什么事都会迟到。', ['mothers']),
  define('smile', '/smaɪl/', 'a1', [['v.', '微笑'], ['n.', '微笑']], 'She smiled and tapped her pocket.', '她笑着拍了拍口袋。', ['smiles', 'smiled', 'smiling']),
  define('quiet', '/ˈkwaɪət/', 'a1', [['adj.', '安静的']], 'The harbor was quiet that night.', '那晚港口很安静。', ['quieter', 'quietest', 'quietly']),
  define('warm', '/wɔːrm/', 'a1', [['adj.', '温暖的'], ['v.', '使变暖']], 'The paper might still be warm.', '那张纸也许还带着温度。', ['warmer', 'warmest', 'warmly']),
  define('read', '/riːd/', 'a1', [['v.', '读，阅读']], 'He read every depth aloud and thought of her.', '他把每一处水深都念出声，心里想着她。', ['reads', 'reading']),
  define('come', '/kʌm/', 'a1', [['v.', '来，到来']], 'Someone always came up the quay stairs.', '总有人走上码头的石阶。', ['comes', 'came', 'coming']),
  define('make', '/meɪk/', 'a1', [['v.', '制作，使得']], 'He made tea in the little kitchen.', '他在小厨房里泡了茶。', ['makes', 'made', 'making']),
  define('see', '/siː/', 'a1', [['v.', '看见；明白']], 'Nell saw that it was something more complicated.', '内尔看出那是某种更复杂的神情。', ['sees', 'saw', 'seen', 'seeing']),
  define('give', '/ɡɪv/', 'a1', [['v.', '给，交给']], 'He gave her the privacy of the room.', '他把整个房间留给她独处。', ['gives', 'gave', 'given', 'giving']),
  define('know', '/noʊ/', 'a1', [['v.', '知道，认识']], 'I would know it when I held it.', '等我把它捧在手里，自然会知道。', ['knows', 'knew', 'known', 'knowing']),
  define('think', '/θɪŋk/', 'a1', [['v.', '想，认为']], 'I think she is still alive.', '我想她还活着。', ['thinks', 'thought', 'thinking']),
  define('open', '/ˈoʊpən/', 'a1', [['v.', '打开'], ['adj.', '开着的']], 'The pages were open in both hands.', '书页在她双手间摊开着。', ['opens', 'opened', 'opening']),
  define('close', '/kloʊz/', 'a1', [['v.', '关闭'], ['adj.', '近的，亲密的']], 'He closed the ledger and looked up.', '他合上账簿，抬起头来。', ['closes', 'closed', 'closing']),

  define('lantern', '/ˈlæntərn/', 'a2', [['n.', '提灯，灯笼']], 'The lantern in the window was lit.', '窗边的提灯亮了。', ['lanterns']),
  define('candle', '/ˈkændl/', 'a2', [['n.', '蜡烛']], 'He climbed the stairs with a candle.', '他拿着一支蜡烛走上楼梯。', ['candles']),
  define('shelf', '/ʃelf/', 'a2', [['n.', '架子，书架']], 'Put the book back on the shelf.', '把书放回书架上。', ['shelves', 'shelved', 'shelving']),
  define('stair', '/ster/', 'a2', [['n.', '台阶；（复数）楼梯']], 'The old stairs were wet and narrow.', '旧楼梯又湿又窄。', ['stairs']),
  define('lamp', '/læmp/', 'a2', [['n.', '灯']], 'A green lamp stood on the table.', '桌上放着一盏绿色的台灯。', ['lamps']),
  define('clock', '/klɑːk/', 'a2', [['n.', '时钟']], 'The town clock struck eleven.', '镇上的钟敲了十一下。', ['clocks']),
  define('glass', '/ɡlæs/', 'a2', [['n.', '玻璃；玻璃杯']], 'The window glass was cold.', '窗玻璃很凉。', ['glasses']),
  define('card', '/kɑːrd/', 'a2', [['n.', '卡片']], 'She wrote her name on a card.', '她把名字写在一张卡片上。', ['cards']),
  define('chair', '/tʃer/', 'a2', [['n.', '椅子']], 'There were two chairs by the table.', '桌旁放着两把椅子。', ['chairs']),
  define('floor', '/flɔːr/', 'a2', [['n.', '地板；楼层']], 'Water dripped onto the floor.', '水滴落在地板上。', ['floors']),
  define('head', '/hed/', 'a2', [['n.', '头'], ['v.', '前往']], 'She shook her head and smiled.', '她摇摇头笑了。', ['heads', 'headed', 'heading']),
  define('kitchen', '/ˈkɪtʃɪn/', 'a2', [['n.', '厨房']], 'He made tea in the little kitchen.', '他在小厨房里泡了茶。', ['kitchens']),
  define('light', '/laɪt/', 'a2', [['n.', '光，光线'], ['v.', '点亮'], ['adj.', '明亮的，轻的']], 'She lit the lamp at dusk.', '黄昏时她点亮了灯。', ['lit', 'lights', 'lighting', 'lighter', 'lightest']),
  define('morning', '/ˈmɔːrnɪŋ/', 'a2', [['n.', '早晨，上午']], 'The packet leaves on Tuesday morning.', '班轮周二早上出发。', ['mornings']),
  define('wall', '/wɔːl/', 'a2', [['n.', '墙']], 'A row of maps hung on the wall.', '墙上挂着一排地图。', ['walls']),
  define('town', '/taʊn/', 'a2', [['n.', '城镇']], 'The little town slept under the rain.', '小镇在雨中沉睡。', ['towns']),
  define('fish', '/fɪʃ/', 'a2', [['n.', '鱼'], ['v.', '钓鱼']], 'A fishing boat took the survivors aboard.', '一艘渔船救起了幸存者。', ['fishes', 'fishing', 'fished']),
  define('bell', '/bel/', 'a2', [['n.', '钟，铃']], 'The harbor bell rang twice.', '港口的钟敲了两下。', ['bells']),
  define('page', '/peɪdʒ/', 'a2', [['n.', '页']], 'She turned the pages with care.', '她小心地翻着书页。', ['pages']),
  define('pen', '/pen/', 'a2', [['n.', '钢笔']], 'He set down his pen.', '他放下了笔。', ['pens']),
  define('paper', '/ˈpeɪpər/', 'a2', [['n.', '纸；文件']], 'The paper was pale and unmarked.', '纸张苍白，没有任何标记。', ['papers']),
  define('breakfast', '/ˈbrekfəst/', 'a2', [['n.', '早餐']], 'She asked him questions at breakfast.', '吃早饭时她问他各种问题。', ['breakfasts']),
  define('summer', '/ˈsʌmər/', 'a2', [['n.', '夏天']], 'One evening in late summer, he wrote in the ledger.', '夏末的一个傍晚，他在账簿上写下了记录。', ['summers']),
  define('daughter', '/ˈdɔːtər/', 'a2', [['n.', '女儿']], 'For my daughter, who reads the depths to me.', '给我的女儿，她常在夜里为我念水深。', ['daughters']),
  define('wife', '/waɪf/', 'a2', [['n.', '妻子']], 'The soup his wife made on Fridays.', '他妻子每周五做的汤。', ['wives']),
  define('speak', '/spiːk/', 'a2', [['v.', '说话，讲话']], 'He did not speak for a long time.', '他很久没有说话。', ['speaks', 'spoke', 'spoken', 'speaking']),
  define('keep', '/kiːp/', 'a2', [['v.', '保持，保留；遵守']], 'Keep the lamp lit, Papa.', '爸爸，让灯一直亮着。', ['keeps', 'kept', 'keeping']),
  define('leave', '/liːv/', 'a2', [['v.', '离开；留下']], 'The packet leaves on Tuesday.', '班轮周二出发。', ['leaves', 'left', 'leaving']),
  define('write', '/raɪt/', 'a2', [['v.', '写']], 'She writes to tell me she may take longer.', '她写信告诉我，她可能要更久。', ['writes', 'wrote', 'written', 'writing']),
  define('find', '/faɪnd/', 'a2', [['v.', '找到，发现']], 'You can find the book that was lost.', '你能找到那本丢失的书。', ['finds', 'found', 'finding']),
  define('feel', '/fiːl/', 'a2', [['v.', '感觉，感到']], 'He felt a familiar tiredness settle over him.', '他感到一阵熟悉的倦意袭来。', ['feels', 'felt', 'feeling']),
  define('hear', '/hɪr/', 'a2', [['v.', '听见']], 'Ivo heard the door.', '伊沃听见了门响。', ['hears', 'heard', 'hearing']),
  define('take', '/teɪk/', 'a2', [['v.', '拿，带走；花费']], 'He took the brass key from its hook.', '他从挂钩上取下黄铜钥匙。', ['takes', 'took', 'taken', 'taking']),
  define('hold', '/hoʊld/', 'a2', [['v.', '握住；举行']], 'She held the book open in both hands.', '她双手把书摊开捧着。', ['holds', 'held', 'holding']),
  define('stand', '/stænd/', 'a2', [['v.', '站立；忍受']], 'A girl stood on the mat.', '一个姑娘站在门垫上。', ['stands', 'stood', 'standing']),
  define('tell', '/tel/', 'a2', [['v.', '告诉；讲述']], 'Let them tell Nell that I thought of her.', '让它们告诉内尔，我一直想着她。', ['tells', 'told', 'telling']),
  define('bring', '/brɪŋ/', 'a2', [['v.', '带来']], 'Bring the candle and follow me.', '拿上蜡烛跟我来。', ['brings', 'brought', 'bringing']),
  define('run', '/rʌn/', 'a2', [['v.', '跑；运营，行驶']], 'The packet runs to St. Ilstan twice a week.', '班轮每周两次开往圣伊尔斯坦。', ['runs', 'ran', 'running']),
  define('sit', '/sɪt/', 'a2', [['v.', '坐']], 'Grief came in quietly and sat down.', '悲伤轻轻地走进来，坐了下来。', ['sits', 'sat', 'sitting']),
  define('fast', '/fæst/', 'a2', [['adj.', '快的'], ['adv.', '快地，紧紧地']], 'The packet is faster than the fishing boats.', '班轮比渔船快。', ['faster', 'fastest']),
  define('great', '/ɡreɪt/', 'a2', [['adj.', '大的；伟大的；极好的']], 'She untied the rope with great care.', '她非常小心地解开绳子。', ['greater', 'greatest', 'greatly']),
  define('long', '/lɔːŋ/', 'a2', [['adj.', '长的'], ['adv.', '长久地']], 'The stairs were long and narrow.', '楼梯又长又窄。', ['longer', 'longest']),
  define('late', '/leɪt/', 'a2', [['adj.', '迟的，晚的'], ['adv.', '迟，晚']], 'One evening in late summer, he wrote in the ledger.', '夏末的一个傍晚，他在账簿上写下记录。', ['later', 'latest']),
  define('high', '/haɪ/', 'a2', [['adj.', '高的'], ['adv.', '高高地']], 'Seawater seeped up on the highest tides.', '涨大潮时，海水会从石缝间渗上来。', ['higher', 'highest', 'highly']),

  define('tide', '/taɪd/', 'b1', [['n.', '潮汐，潮水']], 'The tide came in after dark.', '天黑后涨潮了。', ['tides']),
  define('harbor', '/ˈhɑːrbər/', 'b1', [['n.', '港口，海港']], 'The boats waited quietly in the harbor.', '船只静静地停在港口里。', ['harbors', 'harbour', 'harbours']),
  define('quay', '/kiː/', 'b1', [['n.', '码头']], 'Rain fell on the stone quay.', '雨落在石头码头上。', ['quays']),
  define('wind', '/wɪnd/', 'b1', [['n.', '风']], 'The wind rose from the southwest.', '风从西南方刮起来。', ['winds', 'windy']),
  define('storm', '/stɔːrm/', 'b1', [['n.', '暴风雨']], 'There was a storm in the afternoon.', '下午下了一场暴风雨。', ['storms', 'stormy']),
  define('gull', '/ɡʌl/', 'b1', [['n.', '海鸥']], 'Gulls argued on the roof.', '海鸥在屋顶上吵闹。', ['gulls']),
  define('ink', '/ɪŋk/', 'b1', [['n.', '墨水']], 'Ink was surfacing on the paper.', '墨迹正慢慢浮现在纸上。', ['inks', 'inked', 'inky']),
  define('invitation', '/ˌɪnvɪˈteɪʃn/', 'b1', [['n.', '邀请；请柬']], 'The lamp was either a warning or an invitation.', '那盏灯不是警告，就是邀请。', ['invitations']),
  define('warning', '/ˈwɔːrnɪŋ/', 'b1', [['n.', '警告，警示']], 'The red flag was a warning to sailors.', '那面红旗是对水手的警告。', ['warnings', 'warn', 'warns', 'warned']),
  define('satchel', '/ˈsætʃəl/', 'b1', [['n.', '书包，挎包']], 'She held a satchel against her chest.', '她把书包紧紧抱在胸前。', ['satchels']),
  define('pilot', '/ˈpaɪlət/', 'b1', [['n.', '领航员，引水员'], ['v.', '驾驶，引导']], 'My father was a harbor pilot.', '我父亲是一名港口领航员。', ['pilots', 'piloting', 'piloted']),
  define('merchant', '/ˈmɜːrtʃənt/', 'b1', [['n.', '商人'], ['adj.', '商业的']], 'Merchant ships waited outside the harbor.', '商船在港口外等候。', ['merchants']),
  define('packet', '/ˈpækɪt/', 'b1', [['n.', '定期邮船，班轮；小包']], 'The morning packet left for St. Ilstan.', '早班邮船开往圣伊尔斯坦。', ['packets']),
  define('loft', '/lɔːft/', 'b1', [['n.', '阁楼，顶楼']], 'They climbed up to the old chart loft.', '他们爬上旧日的海图阁楼。', ['lofts']),
  define('passenger', '/ˈpæsɪndʒər/', 'b1', [['n.', '乘客，旅客']], 'The passengers crowded onto the deck.', '乘客们挤上了甲板。', ['passengers']),
  define('survivor', '/sərˈvaɪvər/', 'b1', [['n.', '幸存者，生还者']], 'A fishing boat took on the survivors.', '一艘渔船接走了幸存者。', ['survivors', 'survive', 'survives', 'survived', 'surviving', 'survival']),
  define('weather', '/ˈweðər/', 'b1', [['n.', '天气']], 'The pilots came to argue about the weather.', '领航员们聚在一起争论天气。'),
  define('southwest', '/ˌsaʊθˈwest/', 'b1', [['n.', '西南'], ['adj.', '西南的']], 'Wind rose from the southwest.', '风从西南方刮起来。', ['south-west']),
  define('coast', '/koʊst/', 'b1', [['n.', '海岸，海滨']], 'Half the pilots on the coast kept a copy.', '沿海一半的领航员都带着一本。', ['coasts', 'coastal']),
  define('frame', '/freɪm/', 'b1', [['n.', '画框，框架'], ['v.', '装框']], 'A row of framed maps hung on the wall.', '墙上挂着一排镶框的地图。', ['framed', 'frames', 'framing']),
  define('familiar', '/fəˈmɪliər/', 'b1', [['adj.', '熟悉的']], 'He felt a familiar tiredness settle over him.', '他感到一阵熟悉的倦意袭来。'),
  define('patient', '/ˈpeɪʃnt/', 'b1', [['adj.', '有耐心的'], ['n.', '病人']], 'The sea is slow and patient.', '大海缓慢而有耐心。', ['patients', 'patiently']),
  define('heat', '/hiːt/', 'b1', [['v.', '加热'], ['n.', '热，热度']], 'The building was heated by old pipes.', '这栋楼靠老式管道供暖。', ['heated', 'heating', 'heats']),
  define('pipe', '/paɪp/', 'b1', [['n.', '管子，管道']], 'A book was wedged behind the heating pipes.', '一本书卡在暖气管后面。', ['pipes']),
  define('drawer', '/drɔːr/', 'b1', [['n.', '抽屉']], 'He opened the lowest drawer of the catalogue.', '他打开目录柜最底层的抽屉。', ['drawers']),
  define('handle', '/ˈhændl/', 'b1', [['n.', '把手'], ['v.', '处理']], 'Her fingers ran along the drawer handles.', '她的手指沿着抽屉把手滑过。', ['handles', 'handled', 'handling']),
  define('print', '/prɪnt/', 'b1', [['v.', '印刷'], ['n.', '印刷品']], 'The harbor office printed the tables every spring.', '港务局每年春天印制潮汐表。', ['printed', 'prints', 'printing', 'printer', 'printers']),
  define('repair', '/rɪˈper/', 'b1', [['v.', '修理，修补']], 'He repaired the spine with great care.', '他非常小心地修补书脊。', ['repaired', 'repairs', 'repairing']),
  define('replace', '/rɪˈpleɪs/', 'b1', [['v.', '替换，取代']], 'The lamp had not been replaced since before the war.', '那盏灯自战前起就没换过。', ['replaced', 'replaces', 'replacing', 'replacement']),
  define('recover', '/rɪˈkʌvər/', 'b1', [['v.', '找回，恢复']], 'She recovered the tide tables her father lost.', '她找回了父亲遗失的潮汐表。', ['recovered', 'recovers', 'recovering', 'recovery']),
  define('return', '/rɪˈtɜːrn/', 'b1', [['v.', '返回；归还']], 'Some books return in a week; some take a year.', '有些书一周就回来，有些要一年。', ['returned', 'returns', 'returning']),
  define('borrow', '/ˈbɑːroʊ/', 'b1', [['v.', '借入，借用']], 'She was sorry she had borrowed the book.', '她很抱歉没打招呼就借走了那本书。', ['borrowed', 'borrows', 'borrowing']),
  define('borrower', '/ˈbɑːroʊər/', 'b1', [['n.', '借阅者，借用人']], 'The ledger recorded every borrower.', '账簿上记着每一位借阅者。', ['borrowers']),
  define('mend', '/mend/', 'b1', [['v.', '修补，缝补']], 'She learned to mend a torn signature.', '她学会了修补撕坏的书帖。', ['mended', 'mends', 'mending']),
  define('wrap', '/ræp/', 'b1', [['v.', '包裹，裹住']], 'She wrapped the book in oilcloth.', '她用油布把书包好。', ['wrapped', 'wraps', 'wrapping']),
  define('crowd', '/kraʊd/', 'b1', [['v.', '拥挤，挤满'], ['n.', '人群']], 'Passengers crowded onto the deck.', '乘客们挤上了甲板。', ['crowded', 'crowds', 'crowding']),
  define('argue', '/ˈɑːrɡjuː/', 'b1', [['v.', '争论，论证']], 'The gulls were arguing on the roof.', '海鸥在屋顶上争吵不休。', ['argued', 'argues', 'arguing', 'argument', 'arguments']),
  define('staircase', '/ˈsterkeɪs/', 'b1', [['n.', '楼梯']], 'He looked at the staircase, then back at her.', '他看看楼梯，又回头看看她。', ['staircases']),
  define('seawater', '/ˈsiːwɔːtər/', 'b1', [['n.', '海水']], 'Seawater seeped up between the stones.', '海水从石缝间渗了上来。'),
  define('firm', '/fɜːrm/', 'b1', [['adj.', '坚定的，牢固的']], 'On the last page, in a firmer hand, he wrote an entry.', '在最后一页，他用更坚定的笔迹写下一条记录。', ['firmer', 'firmest', 'firmly']),
  define('librarian', '/laɪˈbreriən/', 'b1', [['n.', '图书馆员，图书管理员']], 'The moment of return was not for the librarian.', '书归来的那一刻，不属于图书管理员。', ['librarians']),
  define('keeper', '/ˈkiːpər/', 'b1', [['n.', '看守人，保管人']], 'To my father, the keeper of the lamp.', '献给我的父亲，守灯的人。', ['keepers']),

  define('ledger', '/ˈledʒər/', 'b2', [['n.', '账簿，登记簿']], 'He wrote the name in the ledger.', '他把名字记在账簿上。', ['ledgers']),
  define('catalogue', '/ˈkætəlɔːɡ/', 'b2', [['n.', '目录，索引']], 'The card catalogue held a hundred drawers.', '卡片目录有一百个小抽屉。', ['catalogues', 'catalog', 'catalogs']),
  define('alcove', '/ˈælkoʊv/', 'b2', [['n.', '壁龛，凹室']], 'The alcove was just wide enough for a table.', '这个凹室刚好放得下一张桌子。', ['alcoves']),
  define('landing', '/ˈlændɪŋ/', 'b2', [['n.', '楼梯平台；着陆']], 'On the second landing they passed a window.', '在第二个楼梯平台，他们经过一扇窗。', ['landings']),
  define('chart', '/tʃɑːrt/', 'b2', [['n.', '图表；海图']], 'The room had once been a chart loft.', '这个房间曾经是存放海图的阁楼。', ['charts']),
  define('shoal', '/ʃoʊl/', 'b2', [['n.', '浅滩；鱼群']], 'The pilot took the ship past the shoals.', '领航员引领船只穿过浅滩。', ['shoals']),
  define('grief', '/ɡriːf/', 'b2', [['n.', '悲伤，哀痛']], 'Grief was rarely loud in a library.', '在图书馆里，悲伤很少喧哗。', ['griefs']),
  define('legible', '/ˈledʒəbl/', 'b2', [['adj.', '清晰可辨的，易读的']], 'The pencil writing was faint but legible.', '铅笔字迹很淡，却清晰可辨。', ['legibly']),
  define('overdue', '/ˌoʊvərˈduː/', 'b2', [['adj.', '逾期未还的，过期的']], 'The book was fourteen years overdue.', '这本书逾期了十四年。'),
  define('bookbinding', '/ˈbʊkbaɪndɪŋ/', 'b2', [['n.', '书籍装订']], 'She sailed to St. Ilstan to study bookbinding.', '她乘船去圣伊尔斯坦学习书籍装订。'),
  define('pewter', '/ˈpjuːtər/', 'b2', [['n.', '白镴，锡合金']], 'The sky was the color of old pewter.', '天空像旧白镴一样灰暗。'),
  define('smudge', '/smʌdʒ/', 'b2', [['v.', '弄脏，涂污'], ['n.', '污迹']], 'The last line was smudged by rain.', '最后一行被雨水晕开了。', ['smudged', 'smudges', 'smudging']),
  define('bindery', '/ˈbaɪndəri/', 'b2', [['n.', '装订作坊，装订厂']], 'A woman runs a bindery in St. Ilstan.', '圣伊尔斯坦有位女士经营着一家装订作坊。', ['binderies']),
  define('valuable', '/ˈvæljuəbl/', 'b2', [['adj.', '贵重的，有价值的']], 'The books people seek are rarely valuable.', '人们寻找的书往往并不值钱。', ['valuables']),
  define('stairwell', '/ˈsterwel/', 'b2', [['n.', '楼梯井，楼梯间']], 'The stairwell smelled of salt and old paper.', '楼梯间弥漫着盐和旧纸的气味。', ['stairwells']),
  define('signature', '/ˈsɪɡnətʃər/', 'b2', [['n.', '签名；书帖']], 'She learned to mend a torn signature.', '她学会了修补破损的书帖。', ['signatures']),
  define('depth', '/depθ/', 'b2', [['n.', '深度；深处']], 'He read every depth aloud.', '他把每一处水深都念出声。', ['depths']),
  define('fade', '/feɪd/', 'b2', [['v.', '褪色，逐渐消失']], 'The coastlines had faded to weak tea.', '海岸线已经褪成了淡茶色。', ['faded', 'fades', 'fading']),
  define('margin', '/ˈmɑːrdʒɪn/', 'b2', [['n.', '页边空白；边缘']], 'He wrote small things in the margins.', '他在页边空白处写下琐碎的小事。', ['margins']),
  define('column', '/ˈkɑːləm/', 'b2', [['n.', '栏，列；柱子']], 'Beside the neat columns of soundings.', '在整齐的水深数据栏旁。', ['columns']),
  define('particular', '/pərˈtɪkjələr/', 'b2', [['adj.', '特别的，特定的']], 'Grief came in and asked for a particular book.', '悲伤走进来，点名要某一本书。'),
  define('complicated', '/ˈkɑːmplɪkeɪtɪd/', 'b2', [['adj.', '复杂的']], 'It was something more complicated than joy.', '那是某种比喜悦更复杂的情绪。', ['complicate', 'complicates', 'complicating']),
  define('tiredness', '/ˈtaɪərdnəs/', 'b2', [['n.', '疲倦，疲惫']], 'A familiar tiredness settled over him.', '一阵熟悉的倦意落在他身上。', ['tired', 'tire', 'tires', 'tiring']),
  define('patience', '/ˈpeɪʃns/', 'b2', [['n.', '耐心']], 'She waited with the patience of the tide.', '她像潮水一样耐心地等待。'),
  define('carelessly', '/ˈkerləsli/', 'b2', [['adv.', '粗心地，漫不经心地']], 'The sea does not erase things carelessly.', '大海不会随意抹去什么。', ['careless', 'carelessness']),
  define('shade', '/ʃeɪd/', 'b2', [['n.', '阴凉处；灯罩'], ['v.', '遮蔽']], 'A green-shaded lamp stood in the nook.', '角落里放着一盏绿罩台灯。', ['shaded', 'shades', 'shading']),
  define('brass', '/bræs/', 'b2', [['n.', '黄铜']], 'He took the brass key from its hook.', '他从挂钩上取下黄铜钥匙。'),
  define('mist', '/mɪst/', 'b2', [['n.', '薄雾']], 'Harbor lights blurred in the evening mist.', '港口的灯火在暮霭中模糊成一片。', ['mists', 'misty']),
  define('speck', '/spek/', 'b2', [['n.', '小点，斑点']], 'The packet was a white speck against the gray.', '班轮成了灰色天地间的一个白点。', ['specks']),
  define('damp', '/dæmp/', 'b2', [['adj.', '潮湿的']], 'The shelf bottoms were dark with damp.', '书架底部因潮湿而发暗。'),
  define('press', '/pres/', 'b2', [['n.', '压平机，印刷机'], ['v.', '压，按']], 'A book that had come home wet needed the press.', '受潮归来的书需要压平。', ['pressed', 'presses', 'pressing']),
  define('floorboard', '/ˈflɔːrbɔːrd/', 'b2', [['n.', '地板（单块木板）']], 'Water dripped onto the floorboards.', '水滴落在木地板上。', ['floorboards']),
  define('coastline', '/ˈkoʊstlaɪn/', 'b2', [['n.', '海岸线']], 'The coastlines had faded to the color of weak tea.', '海岸线已经褪成了淡茶色。', ['coastlines']),
  define('surface', '/ˈsɜːrfɪs/', 'b2', [['v.', '浮出水面，浮现'], ['n.', '表面']], 'Ink was surfacing on the paper.', '墨迹正慢慢在纸上浮现。', ['surfaced', 'surfaces', 'surfacing']),
  define('blur', '/blɜːr/', 'b2', [['v.', '使模糊'], ['n.', '模糊不清的事物']], 'The harbor lights blurred like ink in water.', '港口的灯火像水中的墨迹一样晕开。', ['blurred', 'blurs', 'blurring', 'blurry']),
  define('unfold', '/ʌnˈfoʊld/', 'b2', [['v.', '展开，打开']], 'Then he unfolded the letter.', '然后他展开了那封信。', ['unfolded', 'unfolds', 'unfolding']),
  define('seabed', '/ˈsiːbed/', 'b2', [['n.', '海床，海底']], 'Old things lie sleeping on the seabed.', '旧物沉睡在海床上。', ['sea-bed', 'seabeds']),
  define('sluice', '/sluːs/', 'b2', [['n.', '水闸'], ['v.', '冲洗']], 'He opened the sluice to let the water out.', '他打开水闸放水。', ['sluices', 'sluiced', 'sluicing']),

  define('slanting', '/ˈslæntɪŋ/', 'c1', [['adj.', '倾斜的，斜的']], 'He wrote in his careful, slanting hand.', '他用工整而微斜的字迹写着。', ['slant', 'slants', 'slanted']),
  define('unmarked', '/ʌnˈmɑːrkt/', 'c1', [['adj.', '未做标记的，无痕迹的']], 'The pages were pale and unmarked.', '书页苍白，没有任何字迹。'),
  define('unsteady', '/ʌnˈstedi/', 'c1', [['adj.', '不稳的，颤抖的']], 'She read the first line in an unsteady voice.', '她用发颤的声音念出第一行。', ['unsteadily', 'unsteadiness']),
  define('wedge', '/wedʒ/', 'c1', [['v.', '把…塞入，楔入'], ['n.', '楔子']], 'The book was wedged behind the heating pipes.', '那本书卡在暖气管后面。', ['wedged', 'wedges', 'wedging']),
  define('rustle', '/ˈrʌsl/', 'c1', [['v.', '沙沙作响'], ['n.', '沙沙声']], 'The blank pages rustled, though no wind came in.', '明明没有风，空白的书页却沙沙作响。', ['rustled', 'rustles', 'rustling']),
  define('seep', '/siːp/', 'c1', [['v.', '渗出，渗漏']], 'On the highest tides, seawater seeped up between the stones.', '涨大潮时，海水会从石缝间渗上来。', ['seeped', 'seeps', 'seeping']),
  define('streak', '/striːk/', 'c1', [['v.', '在…上留下条痕'], ['n.', '条纹']], 'They passed a window streaked with rain.', '他们经过一扇布满雨痕的窗。', ['streaked', 'streaks', 'streaking', 'streaky']),
  define('swollen', '/ˈswoʊlən/', 'c1', [['adj.', '肿胀的，膨胀的']], 'She found a book with its cover swollen with water.', '她找到一本封面被水泡胀的书。', ['swell', 'swells', 'swelling', 'swelled']),
  define('flicker', '/ˈflɪkər/', 'c1', [['v.', '闪烁，摇曳'], ['n.', '闪烁']], 'The lamp on the table began to flicker.', '桌上的灯开始闪烁起来。', ['flickered', 'flickers', 'flickering']),
  define('logbook', '/ˈlɔːɡbʊk/', 'c1', [['n.', '航海日志，记录簿']], 'The tide tables had come back as a logbook.', '潮汐表回来时，已成了一本航海日志。', ['logbooks']),
  define('phantom', '/ˈfæntəm/', 'c1', [['n.', '幽灵，幻影'], ['adj.', '虚幻的']], 'A pale phantom drifted between the shelves.', '一个苍白的幻影在书架间游荡。', ['phantoms']),
  define('mantle', '/ˈmæntl/', 'c1', [['n.', '披风，斗篷'], ['v.', '覆盖']], 'Night spread its mantle over the harbor.', '夜色将它的斗篷铺展在港口上。', ['mantled', 'mantles', 'mantling']),
  define('monotonous', '/məˈnɑːtənəs/', 'c1', [['adj.', '单调乏味的']], 'The rain kept up its monotonous song.', '雨不停唱着单调的歌。', ['monotonously', 'monotony']),
  define('slumber', '/ˈslʌmbər/', 'c1', [['n.', '睡眠'], ['v.', '安睡']], 'The town lay wrapped in slumber.', '小镇沉沉睡去。', ['slumbers', 'slumbered', 'slumbering']),
  define('luminous', '/ˈluːmɪnəs/', 'c1', [['adj.', '发光的，明亮的']], 'A luminous strip of gold edged the clouds.', '一线明亮的金色镶在云边。', ['luminously', 'luminance']),
  define('solace', '/ˈsɑːləs/', 'c1', [['n.', '安慰，慰藉']], 'He found solace in the quiet of the library.', '他在图书馆的寂静中找到了慰藉。', ['solaced', 'solaces']),
  define('reverie', '/ˈrevəri/', 'c1', [['n.', '幻想，出神，白日梦']], 'She was lost in reverie by the window.', '她望着窗外，陷入遐想。', ['reveries']),
  define('cadence', '/ˈkeɪdns/', 'c1', [['n.', '节奏，韵律；语调']], 'He read the letter in a slow cadence.', '他用缓慢的语调念着那封信。', ['cadences']),
  define('vestige', '/ˈvestɪdʒ/', 'c1', [['n.', '痕迹，遗迹']], 'The last vestige of daylight left the sky.', '天边最后一丝日光消失了。', ['vestiges', 'vestigial']),
  define('inkling', '/ˈɪŋklɪŋ/', 'c1', [['n.', '模糊的想法，略知']], 'He had no inkling that the letter would arrive.', '他丝毫没想到那封信会寄来。', ['inklings']),
  define('elusive', '/ɪˈluːsɪv/', 'c1', [['adj.', '难以捉摸的，难以找到的']], 'Sleep stayed elusive until the tide turned.', '直到潮水转向，睡意仍迟迟不来。', ['elude', 'eludes', 'eluded', 'elusiveness']),
  define('melancholy', '/ˈmelənkɑːli/', 'c1', [['n.', '忧郁，伤感'], ['adj.', '忧郁的']], 'A gentle melancholy filled the empty room.', '淡淡的忧伤充满了空房间。', ['melancholic']),
  define('silhouette', '/ˌsɪluˈet/', 'c1', [['n.', '剪影，轮廓']], 'The lighthouse stood in dark silhouette.', '灯塔只剩下一个黑色的剪影。', ['silhouettes', 'silhouetted']),
  define('murmur', '/ˈmɜːrmər/', 'c1', [['v.', '低语，喃喃'], ['n.', '低语声']], 'She murmured a word of thanks.', '她低声说了句谢谢。', ['murmured', 'murmurs', 'murmuring']),
  define('resilient', '/rɪˈzɪliənt/', 'c1', [['adj.', '有韧性的，能迅速恢复的']], 'Paper is fragile, but stories are resilient.', '纸张易碎，故事却坚韧。', ['resilience', 'resiliency', 'resiliently']),
  define('serene', '/səˈriːn/', 'c1', [['adj.', '宁静的，安详的']], 'Her face was serene in the lamplight.', '灯光下她的面容安详。', ['serenely', 'serenity']),
  define('tranquil', '/ˈtræŋkwɪl/', 'c1', [['adj.', '平静的，安宁的']], 'The harbor was tranquil at dawn.', '黎明时分的港口宁静安详。', ['tranquility', 'tranquilly', 'tranquillity']),
  define('wistful', '/ˈwɪstfl/', 'c1', [['adj.', '惆怅的，留恋的']], 'She gave the empty shelf a wistful look.', '她惆怅地望了一眼空书架。', ['wistfully', 'wistfulness']),
  define('yearning', '/ˈjɜːrnɪŋ/', 'c1', [['n.', '渴望，向往'], ['adj.', '渴望的']], 'A sudden yearning for home filled her.', '一阵突如其来的思乡之情涌上心头。', ['yearn', 'yearns', 'yearned']),
  define('lucid', '/ˈluːsɪd/', 'c1', [['adj.', '清晰易懂的，清澈的']], 'The letter was short and lucid.', '那封信简短而清晰。', ['lucidity', 'lucidly']),
  define('nuance', '/ˈnuːɑːns/', 'c1', [['n.', '细微差别']], 'He caught every nuance of her tone.', '他听出了她语气里的每一丝细微变化。', ['nuances', 'nuanced']),
  define('poignant', '/ˈpɔɪnjənt/', 'c1', [['adj.', '令人感伤的，辛酸的']], 'The empty chair was a poignant reminder.', '那把空椅子令人心酸。', ['poignantly', 'poignancy']),

  define('irreplaceable', '/ˌɪrɪˈpleɪsəbl/', 'c2', [['adj.', '不可替代的，独一无二的']], 'The books people seek are only irreplaceable.', '人们寻找的书，只是无可替代。'),
  define('unanswered', '/ʌnˈænsərd/', 'c2', [['adj.', '未答复的，未回应的']], 'He took down The Book of Unanswered Letters.', '他取下了那本《未回信札》。'),
  define('soundings', '/ˈsaʊndɪŋz/', 'c2', [['n.', '测深数据，水深测量']], 'Beside the neat columns of soundings, he wrote small things.', '在整齐的水深记录栏旁，他写下琐碎的小事。', ['sounding']),
  define('crossbar', '/ˈkrɔːsbɑːr/', 'c2', [['n.', '横档，横杆']], 'He made his sevens with a crossbar.', '他写数字七总要加一横。', ['crossbars']),
  define('christening', '/ˈkrɪsənɪŋ/', 'c2', [['n.', '洗礼命名仪式']], 'She would be late to her own christening.', '她连自己的洗礼都会迟到。', ['christen', 'christened', 'christens']),
  define('oilcloth', '/ˈɔɪlklɔːθ/', 'c2', [['n.', '油布']], 'She wrapped the book in oilcloth to keep it dry.', '她用油布把书包好以防受潮。'),
  define('mislaid', '/ˌmɪsˈleɪd/', 'c2', [['adj.', '放错地方的，遗失的']], 'A card marked Mislaid in a Move.', '一张标着“搬迁中遗失”的卡片。', ['mislay', 'mislays', 'mislaying']),
  define('fathomless', '/ˈfæðəmləs/', 'c2', [['adj.', '深不可测的，无底的']], 'The sea lay dark and fathomless below.', '脚下的大海幽暗而深不可测。', ['fathom', 'fathoms', 'fathomed', 'fathoming']),
  define('half-slumber', '/ˌhæfˈslʌmbər/', 'c2', [['n.', '半睡半醒，浅眠']], 'He woke from a half-slumber at the sound of rain.', '雨声把他从浅眠中唤醒。', ['half slumber']),
  define('ephemeral', '/ɪˈfemərəl/', 'c2', [['adj.', '短暂的，转瞬即逝的']], 'Fame is ephemeral; a good sentence lasts.', '名声转瞬即逝，好句子却能长存。', ['ephemerally', 'ephemera']),
  define('gossamer', '/ˈɡɑːsəmər/', 'c2', [['n.', '蛛丝，薄纱'], ['adj.', '轻薄如丝的']], 'A gossamer of mist hung over the water.', '一层薄纱般的雾笼罩着水面。'),
  define('reverberate', '/rɪˈvɜːrbəreɪt/', 'c2', [['v.', '回响，回荡']], 'The harbor bell reverberated over the water.', '港口的钟声在水面上回荡。', ['reverberated', 'reverberates', 'reverberating', 'reverberation']),
  define('gloaming', '/ˈɡloʊmɪŋ/', 'c2', [['n.', '暮色，黄昏']], 'They walked home through the gloaming.', '他们在暮色中走回家。'),
  define('labyrinth', '/ˈlæbərɪnθ/', 'c2', [['n.', '迷宫']], 'The old town was a labyrinth of wet lanes.', '老城是一片由湿漉漉小巷组成的迷宫。', ['labyrinths', 'labyrinthine']),
  define('oblivion', '/əˈblɪviən/', 'c2', [['n.', '遗忘，湮没']], 'The lost book sank into oblivion.', '那本丢失的书湮没在遗忘之中。'),
  define('penumbra', '/pəˈnʌmbrə/', 'c2', [['n.', '半影，明暗交界处']], 'He sat in the penumbra of the green lamp.', '他坐在绿灯的半影里。', ['penumbras', 'penumbral']),
  define('surreptitious', '/ˌsɜːrəpˈtɪʃəs/', 'c2', [['adj.', '偷偷摸摸的，秘密的']], 'He cast a surreptitious glance at the clock.', '他偷偷瞥了一眼时钟。', ['surreptitiously']),
  define('serendipity', '/ˌserənˈdɪpəti/', 'c2', [['n.', '意外发现美好事物的运气，机缘巧合']], 'Finding the letter was pure serendipity.', '发现那封信纯属机缘巧合。', ['serendipitous', 'serendipitously']),
  define('ethereal', '/iˈθɪriəl/', 'c2', [['adj.', '空灵的，飘渺的']], 'An ethereal light filled the stairwell.', '一种飘渺的光充满了楼梯间。', ['ethereally']),
  define('quintessential', '/ˌkwɪntɪˈsenʃl/', 'c2', [['adj.', '典型的，最具代表性的']], 'It was the quintessential autumn evening.', '那是最典型的秋日傍晚。', ['quintessence', 'quintessentially']),
];

const LEVELS: EnglishLevel[] = ['a1', 'a2', 'b1', 'b2', 'c1', 'c2'];
const LEGACY_LEVELS: Record<string, EnglishLevel> = { beginner: 'a2', intermediate: 'b1', advanced: 'c1' };

function resolveLevel(raw: unknown): EnglishLevel | undefined {
  if (typeof raw !== 'string') return undefined;
  const key = raw.trim().toLowerCase();
  if ((LEVELS as string[]).includes(key)) return key as EnglishLevel;
  return LEGACY_LEVELS[key];
}

/** 接受 CEFR 代码（大小写不敏感）与旧别名 beginner→a2 / intermediate→b1 / advanced→c1 */
export function normalizeEnglishLevel(raw: unknown, fallback: EnglishLevel = 'b1'): EnglishLevel {
  return resolveLevel(raw) ?? resolveLevel(fallback) ?? 'b1';
}

export function getEnglishLevelLabel(level: EnglishLevel): string {
  return ENGLISH_LEVEL_OPTIONS.find((option) => option.id === level)?.label ?? 'B1';
}

/** 1–2 个义项以「；」连接的简短中文释义 */
export function lensGloss(entry: WordLensEntry): string {
  return entry.senses
    .slice(0, 2)
    .map((sense) => sense.zh)
    .join('；');
}

const ENTRY_INDEX: Map<string, WordLensEntry> = (() => {
  const map = new Map<string, WordLensEntry>();
  for (const entry of WORD_LENS_ENTRIES) {
    for (const key of [entry.word, ...(entry.aliases ?? [])]) {
      const k = key.toLowerCase();
      if (!map.has(k)) map.set(k, entry);
    }
  }
  return map;
})();

function normalizeToken(word: string): string {
  return String(word ?? '')
    .toLowerCase()
    .replace(/[’‘]/g, "'")
    .replace(/^[^a-z]+|[^a-z]+$/g, '');
}

function resolveInflections(token: string): WordLensEntry | undefined {
  const candidates: string[] = [];
  const add = (value: string): void => {
    if (value.length >= 2 && value !== token && !candidates.includes(value)) candidates.push(value);
  };
  const addSingles = (value: string): void => {
    add(value);
    if (value.length > 2) {
      const last = value[value.length - 1];
      const prev = value[value.length - 2];
      if (last === prev && !'aeiou'.includes(last)) add(value.slice(0, -1));
    }
  };

  if (token.endsWith('ies')) add(`${token.slice(0, -3)}y`);
  if (token.endsWith('ied')) add(`${token.slice(0, -3)}y`);
  if (token.endsWith('ves')) {
    add(`${token.slice(0, -3)}f`);
    add(`${token.slice(0, -3)}fe`);
  }
  if (token.endsWith('es')) add(token.slice(0, -2));
  if (token.endsWith('s') && !token.endsWith('ss')) add(token.slice(0, -1));
  if (token.endsWith('ed')) {
    addSingles(token.slice(0, -2));
    add(token.slice(0, -1));
  }
  if (token.endsWith('ing')) {
    addSingles(token.slice(0, -3));
    add(`${token.slice(0, -3)}e`);
    if (token.endsWith('ying')) add(`${token.slice(0, -4)}ie`);
  }
  if (token.endsWith('ier')) add(`${token.slice(0, -3)}y`);
  if (token.endsWith('iest')) add(`${token.slice(0, -4)}y`);
  if (token.endsWith('er')) {
    addSingles(token.slice(0, -2));
    add(token.slice(0, -1));
  }
  if (token.endsWith('est')) {
    addSingles(token.slice(0, -3));
    add(token.slice(0, -2));
  }

  for (const candidate of candidates) {
    const hit = ENTRY_INDEX.get(candidate);
    if (hit) return hit;
  }
  return undefined;
}

function resolve(token: string): WordLensEntry | undefined {
  const direct = ENTRY_INDEX.get(token);
  if (direct) return direct;

  let stem = token;
  if (token.endsWith("'s")) stem = token.slice(0, -2);
  else if (token.endsWith("'")) stem = token.slice(0, -1);
  if (stem !== token && stem.length >= 2) {
    const hit = ENTRY_INDEX.get(stem) ?? resolveInflections(stem);
    if (hit) return hit;
  }
  return resolveInflections(token);
}

/** 查询单词：对大小写、标点包裹、连字符复合词与常见屈折形式不敏感 */
export function lookupWordLens(word: string): WordLensEntry | undefined {
  const token = normalizeToken(word);
  if (!token) return undefined;
  const direct = resolve(token);
  if (direct) return direct;
  if (token.includes('-')) {
    const parts = token.split('-').filter(Boolean);
    for (let i = parts.length - 1; i >= 0; i -= 1) {
      const hit = resolve(parts[i]);
      if (hit) return hit;
    }
  }
  return undefined;
}

/** 从文本中按出现顺序提取某级别的词汇（去重）；enabled=false 时返回空数组 */
export function findLensWords(text: string, level: EnglishLevel, enabled = true): WordLensEntry[] {
  if (!enabled || !text) return [];
  const result: WordLensEntry[] = [];
  const seen = new Set<string>();
  const tokens = text.match(/[A-Za-z]+(?:['’\-][A-Za-z]+)*/g) ?? [];
  for (const token of tokens) {
    const entry = lookupWordLens(token);
    if (!entry || entry.level !== level || seen.has(entry.word)) continue;
    seen.add(entry.word);
    result.push(entry);
  }
  return result;
}
