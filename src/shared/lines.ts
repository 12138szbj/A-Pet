import { areasFor, defaultPinch, type PetRuntimeConfig as Config, type PetScene, type Region } from "./types";
import { graph, outputs } from "./graph";

// Each intent has independent copy for the three characters. New motion IDs may
// share an intent, but playback still comes from the selected partner's own rig.
// 0–2 work, 3–5 private. Wolf / Fire / Dragon. Text bubbles only.
const copy: Record<string, [string, string, string, string, string, string]> = {
  fruitWin: [
    "叼到了。才没摇尾巴。",
    "嗷！一爪接住！",
    "咕噜，果子稳稳的。",
    "一半归你。要挨着吃。",
    "接住啦！第一口给你！",
    "翅膀底下，藏了颗给你的。",
  ],
  fruitMiss: [
    "差一点……再丢。",
    "嗷呜，爪子慢啦！",
    "呜……翅膀收晚了。",
    "果子没了。借个摸摸。",
    "没抢到！那我蹭蹭你！",
    "没捡到果子，捡你手心歇会儿。",
  ],
  click: [
    "嗯？耳朵听着呢。",
    "嗷！在这儿！",
    "唔。龙角动了动。",
    "只蹭一下。……再一下。",
    "嘿！脑袋凑过来啦！",
    "嗯……认得这双手。",
  ],
  ask: [
    "头低好了。顺便摸吧。",
    "嗷呜！这里，拍两下！",
    "呼噜……鳞片有点痒。",
    "耳朵给你。手别急着走。",
    "靠近点！给你摸摸暖烘烘的毛！",
    "翼根留了个位置，等你好久了。",
  ],
  timeout: [
    "没事。趴会儿。",
    "呜。下次再玩！",
    "尾巴收好，等一会儿。",
    "那我就……趴在你脚边。",
    "下回要补个大大的抱抱！",
    "不急，翅膀给你留着。",
  ],
  pat: [
    "……尾巴自己动的。",
    "呼噜噜！舒服！",
    "嗯，鳞缝顺了。",
    "爪子勾住了。先别走。",
    "再来！让我把你拱个满怀！",
    "好暖……再靠一小会儿。",
  ],
  patShow: [
    "毛蓬起来了。",
    "嗷！翅膀都立起来了！",
    "喉咙里打了个小滚雷。",
    "把下巴搁你手上。别笑。",
    "来！把两只爪子都给你！",
    "把龙角低下来，刚好碰到你。",
  ],
  patRelax: [
    "呼……有点困。",
    "咕噜咕噜，趴平啦！",
    "慢慢梳，别逆鳞。",
    "闻着你的味道，困了。",
    "你一摸，我这团火就软啦！",
    "喉咙里的呼噜声，只给你听。",
  ],
  care0: [
    "看远点。那边有鸟。",
    "抬头！看云跑！",
    "看会儿远山，眼睛歇歇。",
    "看看窗外。也看看我。",
    "抬头一下，碰个鼻尖！",
    "看累了？靠过来，翅膀遮点光。",
  ],
  care1: [
    "水碗空了。你也喝。",
    "咕咚！一起喝水！",
    "喝点水，再慢慢来。",
    "喝完水，回来挨着我。",
    "喝口水！给你留了暖位置！",
    "水在旁边，我在你身边。",
  ],
  care2: [
    "伸个懒腰。像我这样。",
    "爪子举高！拉长长！",
    "慢慢展翼。肩膀也松松。",
    "懒腰伸完了……能挠挠背吗？",
    "一起伸懒腰，再抱一抱！",
    "肩膀松下来。让尾巴轻轻圈一圈。",
  ],
  care3: [
    "天暗了。该回窝了。",
    "巡完一圈！歇爪！",
    "夜深了，收翼歇歇。",
    "窝里给你空了半边。",
    "回窝啦！我把垫子焐热了！",
    "灯暗下来，就剩你和我了。",
  ],
  care4: [
    "走两步？爪子闲了。",
    "走呀！绕一圈！",
    "起来走走，我慢慢跟。",
    "你走慢点，我想蹭着你走。",
    "绕一圈！回来给个摸摸！",
    "一起散步吧。尾尖牵着你。",
  ],
  head: [
    "耳尖，轻点。",
    "嗷！角可结实了！",
    "龙角边上有点痒。",
    "耳背也想被你摸。",
    "脑袋都给你揉！",
    "低头了。额头贴一下？",
  ],
  chest: [
    "胸毛又乱了。",
    "呼！这里暖吧！",
    "胸鳞一片片顺着来。",
    "埋进毛里就别动了。",
    "往这儿靠！暖得像太阳！",
    "听见咚咚声了？离你近就这样。",
  ],
  tail: [
    "尾巴会痒！",
    "嘿！小心尾焰！",
    "尾尖轻轻摆了摆。",
    "尾巴缠住了。嗯，故意的。",
    "尾巴绕个圈，把你圈住！",
    "尾尖悄悄勾住你的手腕。",
  ],
  body: [
    "毛压扁了。",
    "嗷！弹回来啦！",
    "唔，鳞片滑，慢些。",
    "再靠近一点……就一点。",
    "来，抱紧这团热乎乎的火！",
    "靠稳了。我的体温慢慢传给你。",
  ],
  paws: [
    "爪垫不许挠。",
    "击个爪！",
    "爪尖收好了。",
    "爪垫只借你捏。",
    "大爪子包住你啦！",
    "爪心贴着掌心，别松。",
  ],
  wings: [
    "风从这边来。",
    "翅膀展开啦！",
    "翼膜薄，轻一点。",
    "挡风而已。没想抱你。",
    "翅膀一合，暖窝归你！",
    "两翼合起来，就听不见外面的风了。",
  ],
  idle: [
    "趴着听风。",
    "呼！小火苗值班！",
    "呼——静静守着。",
    "我没等你。只是这儿有你的味道。",
    "太阳底下，挨着你才舒服！",
    "尾巴圈好，陪你静一会儿。",
  ],
  alert: [
    "嘘。有动静。",
    "嗷？谁来啦！",
    "远处有脚步声。",
    "耳朵一动，就知道是你。",
    "闻到你了！藏不住！",
    "千百种脚步里，我认得你的。",
  ],
  anger: [
    "呜……别闹。",
    "哼！尾焰冒高了！",
    "低吼……该停了。",
    "不理你了。……摸一下再说。",
    "哼！要顺毛才肯好！",
    "先别闹。让我靠你一会儿就好。",
  ],
  fear: [
    "耳朵贴平了……",
    "呜！火苗抖了一下！",
    "翅膀收紧了。",
    "没怕。借你怀里躲一下。",
    "哇！快让我钻到你身边！",
    "靠紧些，风声就小了。",
  ],
  happy: [
    "才没笑。",
    "嗷呜——！",
    "呼噜，尾尖轻轻敲地。",
    "见到你才会摇。别说出去。",
    "最喜欢你回来时这一刻！",
    "一见你，鳞片都暖了。",
  ],
  relax: [
    "伸爪。呼……",
    "趴下晒太阳喽！",
    "慢慢舒展翼骨。",
    "借你的膝盖打个盹。",
    "靠着你，四爪都松啦！",
    "在你身边，才舍得卸下重翼。",
  ],
  sad: [
    "呜……",
    "呜，火苗蔫了。",
    "尾巴垂下来了。",
    "不要走太远。",
    "耳朵都垂了，抱抱嘛！",
    "今天想躲进你身边的小角落。",
  ],
  shock: [
    "嗷？！",
    "嚯！吓飞啦！",
    "唔！鳞片都立起来了。",
    "吓我一跳！尾巴要你哄。",
    "哎呀！扑你怀里啦！",
    "是你啊……让我听一会儿心跳。",
  ],
  show: [
    "看。爪印。",
    "看我的火翼！",
    "展翼，遮住半片天。",
    "漂亮吗？……只问你。",
    "翅膀亮不亮？特意给你看的！",
    "这片最亮的鳞，送给你。",
  ],
  sleepstart: [
    "卷好尾巴……",
    "火苗调小，开睡！",
    "翅膀叠好。",
    "你在这儿，我就睡了。",
    "一起窝进来吧！",
    "翼下还有空，给你留的。",
  ],
  sleeploop: ["呼……呼……", "呼噜噜……", "呼——呼——", "嗯……别松手……", "咕噜……好暖……", "梦里也听见你了……"],
  sleepstand: [
    "眼睛歇一会儿。",
    "站着也能打盹！",
    "合眼听风。",
    "我靠一下，没睡着。",
    "站着也要挨着你！",
    "倚过来，别惊了这场梦。",
  ],
  sleepend: [
    "醒了。天亮了？",
    "哈——又有劲啦！",
    "慢慢睁眼。",
    "醒来第一眼……是你就好。",
    "醒啦！先拱你一下！",
    "还在啊。再靠一会儿。",
  ],
  stun: [
    "星星……好多。",
    "呜哇，地面转圈啦！",
    "眼前有几圈光……",
    "晕……借你手心枕一下。",
    "天旋地转，快接住我！",
    "让我撑着你，缓一缓。",
  ],
  walk: [
    "嗒，嗒。",
    "出门巡一圈！",
    "慢慢走。",
    "脚步放轻，偷偷挨着你。",
    "跟着你走，去哪儿都行！",
    "跟着你的脚步，不慌不忙。",
  ],
  run: [
    "追上了。",
    "冲呀！",
    "风从耳边掠过。",
    "跑这么快……想早点见你。",
    "朝你冲过去啦！",
    "再远，也闻得到你的气息。",
  ],
  moveL: ["往左挪。", "左边来啦！", "左翼收一收。", "往左一点，蹭到你了。", "左爪给你！", "左翼替你挡风。"],
  moveR: ["右边。", "右边到！", "尾巴往右让。", "右边也给我留点位置。", "右爪也给你！", "右翼留给你靠。"],
  jump: ["起！", "蹦高高！", "踏风。", "跳起来，刚好碰到你。", "张开手，接我一下！", "轻轻跃到你身边。"],
  jumpfall: [
    "往下了。",
    "呼——下去啦！",
    "收翼，准备落地。",
    "你会接住我的吧。",
    "往你怀里落喽！",
    "下方是你，真好。",
  ],
  landing: [
    "爪子站稳了。",
    "啪嗒！稳！",
    "落地，收爪。",
    "落在你脚边。刚好。",
    "稳稳落进你的影子里！",
    "停在伸爪就能碰到你的地方。",
  ],
  carry: [
    "爪子悬空了。",
    "嘿，飞高高！",
    "爪子离地了。",
    "抱稳点……再久一点。",
    "举高点！还能蹭到你！",
    "慢些放，我还想被你抱着。",
  ],
  swim: ["划两下。", "扑腾扑腾！", "顺流划水。", "往你那边划。", "扑腾到你手边啦！", "沿着你的影子游过去。"],
  born: [
    "来了。",
    "火苗报到！",
    "从雾里醒来。",
    "是你叫我？……来了。",
    "一喊就来，给你个大大的抱！",
    "从长梦里醒来，还是想见你。",
  ],
  callout: ["嗷呜？", "嗷——！", "咕噜噜？", "只应你的声音。", "再叫一次我的名字！", "你的声音，比风更轻。"],
  die: [
    "趴一会儿。",
    "呜，熄火啦。",
    "歇一歇……",
    "等我醒来，别走。",
    "给我摸摸就有劲啦！",
    "守在我身边，好吗？",
  ],
  hit: ["呜！", "哎哟！", "鳞片一震。", "疼，吹一下。", "拍两下就好啦！", "让我靠你一下。"],
  hit2: [
    "爪子滑了。",
    "哇！退一步！",
    "翅膀震了一下。",
    "没事。你摸摸就行。",
    "往你身边躲一下！",
    "把翅膀搭在你身旁。",
  ],
  hit3: [
    "……毛都炸了。",
    "嗷！翻了个滚！",
    "尾巴撑住了。",
    "毛乱了。帮我顺顺。",
    "翻个滚求抱抱！",
    "尾尖还牵着你。",
  ],
  attack: ["露爪。", "火爪！", "龙爪探出。", "别怕，躲我后面。", "我给你开路！", "站在我翼下。"],
  attack2: [
    "再扑一次。",
    "再来一爪！",
    "又一记扫尾。",
    "扑过去，替你赶走。",
    "追上啦！别离我太远！",
    "尾巴守住你的身后。",
  ],
  charge: [
    "伏低……",
    "火越攒越旺！",
    "鳞间的光聚起来了。",
    "等你的口令。",
    "你一喊我就冲！",
    "借我一点你的暖意。",
  ],
  skill1: ["影子动了。", "烈焰！", "暗影涌起。", "连影子都黏你。", "暖暖的火花送你！", "影子也要护着你。"],
  skill2: ["顺风扑！", "火焰转起来！", "双翼掀风。", "闻到你了。", "火圈绕着你转！", "我替你拢住风。"],
  skill3: ["狼嚎——！", "吼——！", "龙鸣。", "这一声，只喊你。", "听到我喊你没！", "低鸣只传到你耳畔。"],
  skill4: [
    "风向变了。",
    "翼火铺开！",
    "龙翼撑开。",
    "跟紧我的尾巴。",
    "躲进我的火翼里！",
    "翼下的暖意归你。",
  ],
  skill5: [
    "最后一扑。",
    "最后一击！",
    "落爪，收翼。",
    "结束了，来摸摸？",
    "赢了要给我抱抱！",
    "收好爪子，再牵你。",
  ],
  recover: ["收爪。", "收火！", "气息稳了。", "回你身边了。", "回来蹭你啦！", "回到你身边，气息就稳了。"],
  victory: [
    "赢了。",
    "嗷呜，拿下！",
    "赢了，抖抖翼。",
    "奖励？摸耳朵就好。",
    "赢啦！抱起来转一圈！",
    "想把胜利的第一声低鸣给你。",
  ],
  victoryidle: [
    "尾巴没摇。",
    "昂头，挺胸！",
    "风停了。",
    "偷偷摇给你看。",
    "来，贴近点！",
    "和你一起，多停一会儿。",
  ],
  ride: [
    "抓稳。",
    "出发喽！",
    "稳稳托起。",
    "抓紧我的毛，就这次。",
    "贴紧点，我跑得快！",
    "贴着鳞片，听风就好。",
  ],
  hover: ["风有点乱。", "看得好远！", "悬停听风。", "在这儿等你。", "上面也想挨着你！", "我在半空等你伸手。"],
  fly: ["顺风。", "展开火翼！", "滑过云层。", "飞再远也认得你。", "带你去追晚霞！", "把晚风捎回来给你。"],
  lookleft: ["左边有声音。", "左边！", "左边有风。", "左边是你吗？", "在左边等我呀！", "向左，听见你了。"],
  lookright: ["右边呢？", "右边！", "右边有动静。", "右边也找找你。", "往右靠一点嘛！", "向右，看见你了。"],
  lookup: [
    "上面有鸟。",
    "天好亮！",
    "云低了。",
    "抬头就能看见你。",
    "抬头！想碰你的鼻尖！",
    "云遮不住你的影子。",
  ],
  lookdown: [
    "盯住爪印。",
    "脚下有火星！",
    "低头看看。",
    "头低好了。摸吧。",
    "低头给你揉！",
    "低下龙角，让你够得着。",
  ],
  look: ["嗯？", "嗷？", "唔？", "看我一眼。", "在看你呀！", "把目光停在你这里。"],
  cinema: [
    "影子晃了。",
    "亮起来啦！",
    "旧梦掠过。",
    "那时也在等你。",
    "这回要一起看！",
    "很久以前的梦里，也有你。",
  ],
  extra: ["会了。", "看，新招！", "再试一遍。", "新招，先给你看。", "专给你练的！", "这一招，想让你先看。"],
};
const styles = ["傲娇守护", "爽朗豪迈", "沉稳低鸣"];
export function persona(form: string, words = "") {
  const score = [
    /傲娇|高冷|笨拙|嘴硬|憨|狼|害羞|冷淡|守护/g,
    /豪爽|爽朗|豪迈|洒脱|霸气|热血|火神|黑袜|阳光|力量/g,
    /成熟|稳重|沉稳|工人|民工|亲密|欲望|性感|性欲|冥古龙|汗|深情/g,
  ].map((r) => words.match(r)?.length || 0);
  const base = form.startsWith("Fir_") ? 1 : form.startsWith("Gho_") ? 2 : 0;
  const index = Math.max(...score) > 0 ? score.indexOf(Math.max(...score)) : base;
  return { index, name: styles[index], matched: score[index] > 0 };
}
export function intent(name: string) {
  const s = name
    .replace(/^@/, "")
    .replace(/^(Ar|RideFly|FlyBoss|Fly|Boss)(?=[A-Z])/, "")
    .toLowerCase();
  if (name === "FlyStart") return "fly";
  if (s === "movel" || s === "mover") return s === "movel" ? "moveL" : "moveR";
  if (Object.hasOwn(copy, s)) return s;
  for (const [re, key] of groups) if (re.test(s)) return key;
  return "extra";
}
const groups: [RegExp, string][] = [
  [/askpat/, "ask"],
  [/landheavy/, "stun"],
  [/drag|swimidle/, "carry"],
  [/swim/, "swim"],
  [/look/, "look"],
  [/winidle/, "victoryidle"],
  [/win/, "victory"],
  [/relax/, "relax"],
  [/zhaohuan|born/, "born"],
  [/callout/, "callout"],
  [/jq11/, "cinema"],
  [/ride/, "ride"],
  [/hover/, "hover"],
  [/glid|fly/, "fly"],
  [/hit/, "hit"],
  [/end|release/, "recover"],
  [/start|trans|command/, "charge"],
  [/attack/, "attack"],
  [/skill1/, "skill1"],
  [/skill2/, "skill2"],
  [/skill3/, "skill3"],
  [/skill4/, "skill4"],
  [/skill5/, "skill5"],
  [/sit|stay/, "idle"],
  [/fall/, "jumpfall"],
  [/provoke|yingdui/, "alert"],
];
export const textFor = (cfg: Config, key: string) =>
  (Object.hasOwn(copy, key) ? copy[key] : copy.extra)[
    persona(cfg.formId, cfg.lineStyle).index + (cfg.lineMode === "nsfw" ? 3 : 0)
  ];
export function keyOf(scene: PetScene, id: string, owner: number, variant = 0) {
  const a = scene.steps[owner],
    source = intent(a.source);
  if (id === "pinch")
    return scene.steps[graph(scene).edges.find((e) => e.to === owner)?.from ?? -1]?.part || source;
  if (id === "care") return "care" + (variant % 5);
  if (id === "click" && owner === 0) return "click";
  if (id === "pat") return source === "relax" ? "patRelax" : source === "show" ? "patShow" : "pat";
  if (id === "ask" && source === "sad") return "timeout";
  if (id === "combo-time-example") return "care2";
  if (id === "combo-key-example") return "click";
  return source;
}
export function setAuto(cfg: Config, n: PetScene["steps"][number], key: string) {
  n.line = textFor(cfg, key);
  n.suggestion = { key, text: n.line };
}
export function tune(scene: PetScene, id: string, cfg: Config) {
  for (const [i, a] of scene.steps.entries()) {
    if (a.part) {
      const title = areasFor(cfg.formId)[a.part];
      if (title && (!a.label || a.label === areasFor("")[a.part])) a.label = title;
    }
    if (a.voice) continue;
    outputs(scene, i, true).forEach((e, j) => {
      const n = scene.steps[e.to],
        auto = n.suggestion;
      if (auto && auto.text === n.line && n.voice?.lang === "zh-CN") setAuto(cfg, n, auto.key);
    });
  }
  return scene;
}
export function tuneParts(cfg: Config, previous?: string, previousMode = cfg.lineMode) {
  for (const k of Object.keys(areasFor(cfg.formId)) as Region[]) {
    const f = cfg.game.feedback[k];
    if (
      f.line === defaultPinch.feedback[k].line ||
      f.line === textFor({ ...cfg, lineStyle: previous, lineMode: previousMode }, k)
    )
      f.line = textFor(cfg, k);
  }
}

// Save user wording on the voice node itself. It follows the node on move,
// copy and import. Automatically written lines follow the current persona.
export function switchLines(cfg: Config, mode: "sfw" | "nsfw", style: string) {
  const previous = cfg.lineMode ?? "sfw",
    before = cfg.lineStyle;
  cfg.lineMode = mode;
  cfg.lineStyle = style;
  tuneParts(cfg, before, previous);
  for (const [id, scene] of Object.entries(cfg.scenes)) {
    if (previous !== mode)
      for (const [index, n] of scene.steps.entries()) {
        if (!n.voice || n.voice.lang !== "zh-CN" || !n.line) continue;
        if (!n.suggestion || n.suggestion.text !== n.line) {
          n.wording = { ...n.wording, [previous]: n.line };
        } else if (n.wording) delete n.wording[previous];
        const own = n.wording?.[mode];
        if (typeof own === "string") {
          n.line = own;
          delete n.suggestion;
        } else {
          const owner = graph(scene).edges.find((e) => e.to === index && e.from >= 0)?.from;
          setAuto(cfg, n, n.suggestion?.key || (owner === undefined ? "extra" : keyOf(scene, id, owner)));
        }
      }
    tune(scene, id, cfg);
  }
}
