import { areasFor, defaultPinch, type PetRuntimeConfig as Config, type PetScene, type Region } from "./types";
import { graph, outputs } from "./graph";

// Each intent has independent copy for the three characters. New motion IDs may
// share an intent, but playback still comes from the selected partner's own rig.
const copy: Record<string, string[]> = {
  click: ["嗯？我一直在听。", "来了！找我有事，尽管说。", "嗯，我在。手上的活能先放放。"],
  ask: ["手借我一下。就……放头上。", "这边！来，拍拍我的肩！", "过来坐会儿吧。今天特别想挨着你。"],
  timeout: ["忙你的。我在旁边等。", "先忙！这儿有我看着。", "不急。你忙完，咱们再慢慢坐。"],
  pat: ["……手怎么停了？", "痛快！你这手劲儿正好。", "再停一会儿。你手心暖，我舍不得。"],
  patShow: [
    "尾巴自己动的。没高兴。",
    "这一身练得怎么样？来，碰个拳！",
    "这肩膀扛过不少东西，倒怕你轻轻一碰。",
  ],
  patRelax: ["只许你碰这里。", "好手法！肩膀一下就松了。", "嗯，往左一点。就是那块老伤。"],
  care0: [
    "别一直盯着屏幕。看我……旁边那棵树。",
    "看远处！我来替你站一会儿岗。",
    "眼睛歇两分钟。我帮你记着做到哪儿。",
  ],
  care1: ["水放这儿了。我顺手的。", "来，碰个杯！这回喝水。", "忙出一身汗，水得慢慢喝。你也来一口。"],
  care2: [
    "肩膀绷成这样……跟着我伸个懒腰。",
    "挺胸，展肩！跟我来两下。",
    "你肩颈都僵了。转一转，别落下老毛病。",
  ],
  care3: [
    "今天够努力了。回去吧，我送你。",
    "收工！今天这场打得漂亮。",
    "到点了。活儿明天再干，今晚我想独占你一会儿。",
  ],
  care4: [
    "出去走走？我的爪子有点闲。",
    "站起来！陪我绕一圈，慢走也算。",
    "走几步吧。路上你想说什么，我都听。",
  ],
  head: ["耳朵……另一边也要。", "这对角够威风吧！", "当心角尖。我低点头，你接着摸。"],
  chest: ["别把胸毛理得太顺。会露馅的。", "胸肌练得够结实吧？", "贴过来听听。你一靠近，心跳就瞒不住了。"],
  tail: ["尾巴出卖我了……不许笑。", "尾焰收好了，放心摸！", "尾巴缠得太紧就告诉我。"],
  body: ["轻点。痒……我可没笑。", "哈，腰腹也练过！", "一身汗，别蹭脏你。真不介意？那靠近些。"],
  paws: ["爪子给你。牵稳点。", "握个手！这双拳头只替你挡事。", "掌心都是老茧。我轻一点握。"],
  wings: ["风声里有你的味道。", "站里面来！翅膀替你挡风。", "我把翅膀收一收。这里刚好够两个人。"],
  idle: ["没等你。只是这儿看得见门。", "我守这儿，你放手干！", "我在这儿陪着。有事叫我。"],
  alert: ["嘘。听见脚步了。", "背后交给我！", "先别动。我听听那边的动静。"],
  anger: ["再闹，我真要呲牙了。", "打住！有话好好说。", "收手吧。我不想冲你发火。"],
  fear: ["刚才……你没看见吧。", "嚯！够险的，没伤着你吧？", "心跳漏了一拍。你没事就好。"],
  happy: ["嗯。其实挺高兴的。", "好！这事值得庆祝！", "笑什么？见了你自然就笑了。"],
  relax: ["这儿有你的味道，能睡会儿。", "把火收小点，咱们歇会儿。", "卸了这身重担，才觉出肩膀酸。"],
  sad: ["我把耳朵藏好。你别走。", "没打好。下次我带头再来！", "让我缓口气。难受也得认。"],
  shock: ["呜！别突然戳我。", "哎哟！手还挺快！", "慢些。吓得我翅膀都张开了。"],
  show: ["看清了？我只演一遍。", "黑袜拉好，双臂展开！看这架势！", "袖子卷起来。你想看我出力就直说。"],
  sleepstart: ["眼皮有点重。只眯一下。", "我去打个盹，火给你留着。", "收工了。给你留了半边位置。"],
  sleeploop: ["……还在吧。", "呼……暖和……", "……再挨近些。"],
  sleepstand: ["没睡，耳朵还醒着。", "站着也能歇，稳得很！", "靠着我。不碍事，我站得稳。"],
  sleepend: ["醒了。第一眼就看到你……挺好。", "精神满格！今天干点什么？", "天亮了。昨晚睡得踏实吗？"],
  stun: ["怎么有……三个你？", "好家伙，满天星！", "地还在晃。扶我坐一会儿。"],
  walk: ["步子放慢点。跟得上吧？", "大步走！我陪你。", "路还长，一步一步来。"],
  run: ["这点距离，眨眼就到。", "让条道！我来开路！", "我跑一趟，你留在这儿。"],
  moveL: ["左边有空。", "向左一步！", "左边的路平些。"],
  moveR: ["我去右边守着。", "往右让一让！", "我站右边替你挡风。"],
  jump: ["看好了。……落点在哪来着？", "起！看我的爆发力！", "脚下蹬实了，再起身。"],
  jumpfall: ["别担心，我会落地。", "接住了！", "稳住重心，准备落地。"],
  landing: ["四爪着地。没摔。", "落地！稳稳当当。", "到地了，松手吧。"],
  carry: ["提着就提着，别松手。", "举得动我？好臂力！", "我挺沉的。累了就把我放下。"],
  swim: ["爪子都划酸了……", "划起来！看我破浪！", "顺着水走，省力。"],
  born: ["路过。顺便看看你。", "火神到场！有我在，放心！", "听见你叫我，我就来了。"],
  callout: ["叫我？只来得及梳一边毛。", "一声招呼，我就到！", "你喊一声，隔着两界我也认得。"],
  die: ["等一下……让我趴会儿。", "倒下了也能再站起来！", "这回先歇下。你照顾好自己。"],
  hit: ["不疼……嘶。", "这点力道，扛得住！", "挨了一下。骨头没事。"],
  hit2: ["别过来。我还能挡。", "再来！我顶得住。", "我退半步，你别跟过来。"],
  hit3: ["爪子打滑而已。", "够劲！让我缓口气。", "这一下不轻。先找个支点。"],
  attack: ["别眨眼，我走暗处。", "第一拳，开路！", "看准受力的地方，再出手。"],
  attack2: ["第二下，从身后。", "再接我一拳！", "这一回换个角度。"],
  charge: ["别出声，等它再近些。", "蓄力！站我身后。", "先稳住。力气留给最后一下。"],
  skill1: ["影子比我慢了一步。", "烈焰，跟上我的拳头！", "暗处的那半个我，醒醒。"],
  skill2: ["闻到破绽了。", "这回让火焰转起来！", "两股力道得往一处使。"],
  skill3: ["我会护好你。听清了？", "让你看看全力的火神！", "光也好，暗也好，我都接得住。"],
  skill4: ["风向变了。跟紧我。", "这片场子我罩了！", "我把这面撑住，你先过去。"],
  skill5: ["最后一击，别跟丢。", "一鼓作气，收尾！", "到我这边来。该收尾了。"],
  recover: ["好了。你没事吧？", "收招！漂亮！", "收住了。过来让我看看你。"],
  victory: ["赢了。奖励……摸一下就行。", "赢得漂亮！来，击掌！", "赢了。今晚上想跟你喝一杯。"],
  victoryidle: ["别盯着我看，尾巴会乱。", "站稳了，留个纪念！", "这一刻，陪我多站一会儿。"],
  ride: ["抓牢胸毛。别说是我让的。", "坐稳喽！我带你去兜风。", "手搭我肩上。路颠，抱紧些。"],
  hover: ["上面的风有点乱。", "高处看得远！", "我先悬一会儿，看清下面的路。"],
  fly: ["顺风。靠近一点。", "展开双翼，冲！", "有风，省点力气滑过去。"],
  lookleft: ["左边有声音。", "左边情况正常！", "左边我看过了。"],
  lookright: ["右边呢？", "右边交给我！", "右边的风紧了。"],
  lookup: ["上面是什么？", "抬头！好天气！", "云低了，要变天。"],
  lookdown: ["低头……这样方便你摸？", "低头看看，黑袜都沾灰了！", "我弯下腰。现在够得着了吧。"],
  look: ["看着你呢。怎么了？", "抬眼，挺胸！", "看着我的眼睛，慢慢说。"],
  cinema: ["这段记忆，只告诉你。", "这一幕可得看仔细！", "有些旧事，该慢慢讲给你听了。"],
  extra: ["新招。只给你看。", "新练的一手！你来评评。", "这一招刚练熟。你看看合不合适。"],
};
const styles = ["傲娇守护", "爽朗豪迈", "沉稳亲密"];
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
  (Object.hasOwn(copy, key) ? copy[key] : copy.extra)[persona(cfg.formId, cfg.lineStyle).index];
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
export function tuneParts(cfg: Config, previous?: string) {
  for (const k of Object.keys(areasFor(cfg.formId)) as Region[]) {
    const f = cfg.game.feedback[k];
    if (f.line === defaultPinch.feedback[k].line || f.line === textFor({ ...cfg, lineStyle: previous }, k))
      f.line = textFor(cfg, k);
  }
}
