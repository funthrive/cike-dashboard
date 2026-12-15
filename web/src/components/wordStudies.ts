export type WordSense = readonly [part: string, meaning: string, example: string, translation: string];
export type WordStudy = { senses: readonly WordSense[]; phrase: readonly [english: string, chinese: string] };
export const wordStudies: Readonly<Record<string,WordStudy>> = {
 patient:{senses:[['adj.','耐心的；能忍耐的','Try to be patient with yourself.','对自己要有耐心。'],['n.','病人；患者','The patient is waiting for the doctor.','病人正在等待医生。']],phrase:['be patient with','对……有耐心']},
 drizzle:{senses:[['n.','毛毛雨','A light drizzle fell.','下起了毛毛雨。'],['v.','下毛毛雨','It started to drizzle after lunch.','午饭后开始下毛毛雨。']],phrase:['light drizzle','小毛毛雨']},
 snowflake:{senses:[['n.','雪花','A snowflake landed on my sleeve.','一片雪花落在我的袖子上。']],phrase:['falling snowflakes','飘落的雪花']},
 overcast:{senses:[['adj.','阴天的；多云的','The sky is overcast.','天空阴沉沉的。']],phrase:['an overcast sky','阴沉的天空']},
 sunshine:{senses:[['n.','阳光','The room is full of sunshine.','房间里洒满阳光。']],phrase:['in the sunshine','在阳光下']},
 mist:{senses:[['n.','薄雾','Mist covered the hills.','薄雾笼罩着山丘。']],phrase:['morning mist','晨雾']},
 haze:{senses:[['n.','霾；朦胧的烟尘','A haze hung over the city.','城市上空笼罩着一层霾。']],phrase:['through the haze','透过雾霾']},
 thunder:{senses:[['n.','雷声','We heard thunder.','我们听到了雷声。'],['v.','轰鸣；打雷','It thundered all night.','雷声响了一整夜。']],phrase:['a clap of thunder','一声响雷']},
 focus:{senses:[['v.','集中注意力；专注','Take a moment to focus.','花一点时间集中注意力。'],['n.','重点；焦点','The focus of the lesson is vocabulary.','这节课的重点是词汇。']],phrase:['focus on','专注于……']},
 chapter:{senses:[['n.','章；章节','I read one chapter today.','我今天读了一章。']],phrase:['the opening chapter','开篇第一章']},
 savor:{senses:[['v.','细细品味；尽情享受','Take time to savor your meal.','慢慢享用这顿饭。']],phrase:['savor the moment','好好享受这一刻']},
 stroll:{senses:[['v.','悠闲地走；散步','We strolled along the river.','我们沿着河边散步。'],['n.','散步；闲逛','We went for a short stroll.','我们出去散了一会儿步。']],phrase:['go for a stroll','出去散步']},
 pause:{senses:[['v.','暂停；停一下','Pause before you answer.','回答前先停一下。'],['n.','停顿；暂停','There was a brief pause.','中间有一小段停顿。']],phrase:['take a short pause','稍作停顿']},
 neighborhood:{senses:[['n.','街区；社区','I took a walk around the neighborhood.','我在附近街区走了走。']],phrase:['a quiet neighborhood','安静的街区']},
 steady:{senses:[['adj.','平稳的；稳定的','Keep a steady pace.','保持平稳的步调。']],phrase:['at a steady pace','以平稳的步调']},
 spark:{senses:[['n.','火花；火星','Sparks flew from the fire.','火堆里溅出火星。'],['v.','引发；激起','A small idea can spark curiosity.','一个小点子也能激起好奇心。']],phrase:['spark interest','激起兴趣']},
 gentle:{senses:[['adj.','轻柔的；温和的','A gentle breeze came through the window.','一阵微风从窗外吹进来。']],phrase:['a gentle breeze','一阵微风']},
 unfold:{senses:[['v.','展开；逐渐发生','Let the day unfold.','让这一天慢慢展开。']],phrase:['watch events unfold','看事情如何发展']},
 glimpse:{senses:[['n.','一瞥；短暂的一看','I caught a glimpse of the sky.','我瞥见了天空。']],phrase:['catch a glimpse of','瞥见……']},
 bright:{senses:[['adj.','明亮的','The room is bright.','房间很明亮。'],['adj.','有希望的','She has a bright future.','她前途光明。']],phrase:['a bright future','光明的前途']},
 wander:{senses:[['v.','漫步；闲逛','We wandered down a quiet street.','我们沿着一条安静的街道漫步。']],phrase:['wander around','四处走走']},
 balance:{senses:[['n.','平衡','Find a balance that works for you.','找到适合你的平衡。'],['v.','使平衡；兼顾','She balances work and study.','她兼顾工作和学习。']],phrase:['keep your balance','保持平衡']},
 bloom:{senses:[['v.','开花','The flowers bloom in spring.','花儿在春天开放。'],['n.','花朵；花期','The trees are in full bloom.','树上的花开得正盛。']],phrase:['in full bloom','盛开']},
 rhythm:{senses:[['n.','节奏','I like the rhythm of this song.','我喜欢这首歌的节奏。']],phrase:['a steady rhythm','稳定的节奏']},
 gather:{senses:[['v.','收集；聚集','We gathered a few ideas.','我们收集了一些想法。']],phrase:['gather information','收集信息']},
 linger:{senses:[['v.','逗留；迟迟不散','We lingered for a few minutes.','我们又逗留了几分钟。']],phrase:['linger in the air','在空气中久久不散']},
 stride:{senses:[['v.','大步走','She strode across the room.','她大步穿过房间。'],['n.','大步；进步','The team made great strides.','团队取得了很大的进步。']],phrase:['make strides','取得进展']},
 simple:{senses:[['adj.','简单的；不复杂的','Keep the plan simple.','把计划定得简单一些。']],phrase:['a simple idea','一个简单的想法']},
 wonder:{senses:[['v.','想知道；好奇','I wonder what we will see.','我想知道我们会看到什么。'],['n.','惊奇；奇观','The child stared in wonder.','孩子惊奇地看着。']],phrase:['I wonder if…','我想知道是否……']},
 begin:{senses:[['v.','开始','Every day is a chance to begin.','每天都是重新开始的机会。']],phrase:['begin with','从……开始']},
 soft:{senses:[['adj.','柔软的；柔和的','The light was soft.','光线很柔和。']],phrase:['a soft voice','轻柔的声音']},
 trace:{senses:[['n.','痕迹；微量','There was a trace of light.','还有一丝光亮。'],['v.','追查；追溯','We traced the problem back to its source.','我们找到了问题的源头。']],phrase:['a trace of','一丝；一点……']},
 settle:{senses:[['v.','安顿；平静下来','It took a moment to settle.','过了一会儿才平静下来。']],phrase:['settle down','安顿下来；平静下来']},
 float:{senses:[['v.','漂浮','Leaves float on the water.','树叶漂在水面上。']],phrase:['float on the water','漂在水面上']},
 stretch:{senses:[['v.','伸展；拉伸','I like to stretch in the morning.','我喜欢早上做伸展。'],['n.','一段；一片','We walked along a quiet stretch of beach.','我们沿着一段安静的海滩走。']],phrase:['stretch your legs','走走，活动一下腿脚']},
 shimmer:{senses:[['v.','微微闪烁','The water seemed to shimmer.','水面仿佛闪着微光。']],phrase:['shimmer in the light','在光下微微闪烁']},
 breathe:{senses:[['v.','呼吸','Take a moment to breathe.','停一停，呼吸一下。']],phrase:['breathe deeply','深呼吸']},
 tender:{senses:[['adj.','温柔的；柔和的','She gave him a tender smile.','她温柔地朝他笑了笑。']],phrase:['a tender smile','温柔的微笑']},
 fresh:{senses:[['adj.','清新的；新鲜的','The air felt fresh.','空气很清新。']],phrase:['fresh air','新鲜空气']},
 path:{senses:[['n.','小路；路径','A narrow path led to the garden.','一条小路通向花园。']],phrase:['a narrow path','一条窄小的路']},
 rest:{senses:[['v.','休息','You should rest for a while.','你该休息一会儿。'],['n.','休息','Take a short rest.','稍微休息一下。']],phrase:['get some rest','休息一下']},
};
// Keep the curated examples and dates identical in both languages.
export const englishDefinitions: Readonly<Record<string, readonly string[]>> = {
  "patient": [
    "able to wait or handle difficulty calmly",
    "someone receiving medical care"
  ],
  "drizzle": [
    "very light rain",
    "to rain very lightly"
  ],
  "snowflake": [
    "a single crystal or flake of snow"
  ],
  "overcast": [
    "covered by clouds"
  ],
  "sunshine": [
    "light from the sun"
  ],
  "mist": [
    "small drops of water hanging in the air"
  ],
  "haze": [
    "a light cloud of dust, smoke, or moisture that makes the air less clear"
  ],
  "thunder": [
    "the loud sound that follows lightning",
    "to make a loud, deep sound"
  ],
  "focus": [
    "to give your attention to one thing",
    "the main subject or point of attention"
  ],
  "chapter": [
    "a main section of a book"
  ],
  "savor": [
    "to enjoy something slowly and fully"
  ],
  "stroll": [
    "to walk slowly for pleasure",
    "a slow, relaxed walk"
  ],
  "pause": [
    "to stop briefly",
    "a short break in an action or conversation"
  ],
  "neighborhood": [
    "the area and community around where someone lives"
  ],
  "steady": [
    "regular and not changing suddenly"
  ],
  "spark": [
    "a tiny burning piece that flies from a fire",
    "to cause something to begin"
  ],
  "gentle": [
    "soft, calm, or not strong"
  ],
  "unfold": [
    "to open out or develop gradually"
  ],
  "glimpse": [
    "a quick look at something"
  ],
  "bright": [
    "full of light",
    "likely to turn out well"
  ],
  "wander": [
    "to walk without a fixed direction"
  ],
  "balance": [
    "a state in which different things are in proportion",
    "to keep different demands in proportion"
  ],
  "bloom": [
    "to produce flowers",
    "the state or time of having open flowers"
  ],
  "rhythm": [
    "a regular pattern of sounds, movements, or events"
  ],
  "gather": [
    "to bring people or things together"
  ],
  "linger": [
    "to stay or continue for a little longer"
  ],
  "stride": [
    "to walk with long, confident steps",
    "a long step or major advance"
  ],
  "simple": [
    "easy to understand or not complicated"
  ],
  "wonder": [
    "to want to know something",
    "a feeling of amazement"
  ],
  "begin": [
    "to start"
  ],
  "soft": [
    "not hard, harsh, or bright"
  ],
  "trace": [
    "a small sign or amount of something",
    "to follow something back to its source"
  ],
  "settle": [
    "to become calm, stable, or comfortable"
  ],
  "float": [
    "to stay on the surface of a liquid or hang in the air"
  ],
  "stretch": [
    "to extend a muscle or part of the body",
    "a continuous length or area of something"
  ],
  "shimmer": [
    "to shine with a soft, moving light"
  ],
  "breathe": [
    "to take air in and let it out"
  ],
  "tender": [
    "showing gentle care or affection"
  ],
  "fresh": [
    "clean, cool, or newly made"
  ],
  "path": [
    "a narrow way for walking"
  ],
  "rest": [
    "to stop activity and relax",
    "a period without activity"
  ]
};
