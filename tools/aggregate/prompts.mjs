function hasTitle(fields) {
  return Boolean(fields.mainTitle || fields.subTitle);
}

function titleInstructions(fields, layout) {
  if (!hasTitle(fields)) return "没有主标题，没有副标题，不添加任何额外文案、口号或文字占位，不添加标题飘带或文字托底，也不为标题预留空白。";
  const parts = [layout === "landscape" ? "标题位于画面左侧。" : "标题位于画面正中偏上。"];
  parts.push(fields.mainTitle
    ? `主标题文字为「${fields.mainTitle}」，几个大字，字体为「手写」风格，艺术字设计。`
    : "没有主标题，禁止自行补充主标题、口号或大字占位。");
  parts.push(fields.subTitle
    ? `副标题文字为「${fields.subTitle}」，${fields.mainTitle ? "位于主标题下方，带有简约飘带或托底结构，与主标题组合和谐" : "作为唯一文案独立排版，字号克制，不另增主标题"}。`
    : "没有副标题，禁止补充副标题文字、口号、副标题飘带、托底或文字占位。");
  if (fields.titleColor) parts.push(`标题颜色为「${fields.titleColor}」，文字清晰可读，深色背景使用浅色标题，浅色背景使用深色标题。`);
  if (layout === "landscape") parts.push("手写字笔触干净，文字没有投在背景上的阴影，不添加脏污笔刷、灰色雾边或背景残影。");
  return parts.join("");
}

function floatingInstructions(fields) {
  return fields.floatingElement
    ? `空中漂浮着粉色的简约小「${fields.floatingElement}」，颜色和谐，体现空间感和镜头感，有一定视觉冲击力。`
    : "没有额外悬浮装饰元素，不添加漂浮的金币、红包、花瓣、雪花、气泡或其他空中装饰物；不得自行补充替代的悬浮元素。";
}

function robotInstructions(fields) {
  if (fields.removeRobot) return "";
  const landscape = fields.layout === "landscape";
  const position = landscape ? "机器人位于产品堆品台右侧，完整高度不得大于画面高度的三分之一。" : "";
  const ending = landscape ? "底部离开展台一点点，呈现轻微悬浮，底部有淡淡蓝色尾焰。" : "";
  return `画面中加入一个小度机器人吉祥物，严格参考内置机器人参考图。${position}保持机器人角色完全不变，不要改造它的身体比例、脸部屏幕、眼睛形态、材质和轮廓；注意它无手、无脚、无腿，没有手指，呈现悬浮状态。该角色可以身着符合环境特色的轻量服饰，但服饰不能改变机器人本体结构，整体生动俏皮，不要抢占产品主体。${ending}`;
}

function buildPortraitPrompt(fields) {
  return `一张极具视觉冲击力的3D商业广告海报，比例3:4，大师级的3d渲染，材质清晰明确，整体光线柔和明亮，具有C4D和Blender渲染的顶级质感，色彩高饱和度，活泼、科技、年轻化，8k分辨率，极致细节。${hasTitle(fields) ? "产品和标题突出：产品组合位于画面中心偏下，标题位于画面正中偏上。" : "只突出产品主体，产品组合位于画面中心，不为标题预留空白。"}环境简洁，环境完全不抢，突出主体。产品是画面当之无愧的中心和焦点。整体冷暖和谐。画面采用「${fields.mainTone}」作为主色调背景。请根据「${fields.environmentScene}」自动联想并扩写合适的环境氛围，让画面情绪自然、具体、有季节感。

构图上：
产品组合位于画面中心偏下，圆润阶梯展台错落排布。请先严格识别上传产品六面图中的独立产品数量，并只呈现相同数量的产品：如果参考图中只有 1 个产品，海报中只能出现 1 个产品主体，禁止额外添加音箱、摄像头、屏幕、闹钟或任何其他智能家居产品；如果参考图中有多个产品，才可以完整呈现对应数量的多个产品。请严格参考上传的产品六面图：保持产品造型、大小比例和数量逻辑，调整产品和环境光，使其自然融入新场景。该参考图用于控制产品之间的比例；如果有多个产品，会在白底图上放置多个。最高的产品位于中央，其他产品在两侧，产品之间互不遮挡，上下前后高低错落，像电商商品陈列一样精致合理。除了墨镜产品之外，其他产品都要落地。所有产品外观严格参考产品六面图，不要凭空生成参考图之外的新产品。

${titleInstructions(fields, "portrait")}

环境为简约的「${fields.environmentScene}」，细节精致但完全不抢主体，背景为简单渐变色，${hasTitle(fields) ? "保证标题突出" : "保证产品主体突出"}。整体青春活泼。${floatingInstructions(fields)}

${robotInstructions(fields)}`;
}

function buildLandscapePrompt(fields) {
  return `一张极具视觉冲击力的3D商业广告横版 KV，比例${fields.aspectRatio || "1:2"}，宽幅横向构图，大师级的3d渲染，材质清晰明确，整体光线柔和明亮，具有C4D和Blender渲染的顶级质感，色彩高饱和度，活泼、科技、年轻化，8k分辨率，极致细节。整体冷暖和谐。画面采用「${fields.mainTone || ""}」作为主色调背景。请根据「${fields.environmentScene || ""}」自动联想并扩写合适的环境氛围，让画面情绪自然、具体、有季节感。

${hasTitle(fields) ? "横版构图必须清晰分区：标题文字位于画面左侧，占据左侧视觉区域；产品组合位于画面右侧偏中下，是横版画面的商业主体。" : "横版构图以产品组合为视觉中心，不划分标题区，也不为文字预留空白，产品是画面的商业主体。"}${fields.removeRobot ? "" : "白色小度机器人位于产品堆品台右侧，白色机器角色的完整高度必须小于或等于整张画面高度的三分之一。"}

产品组合位于画面右侧偏中下，圆润阶梯展台错落排布。请先严格识别上传产品白底图中的独立产品数量，并只呈现相同数量的产品：如果参考图中只有 1 个产品，海报中只能出现 1 个产品主体，禁止额外添加音箱、摄像头、屏幕、闹钟或任何其他智能家居产品；如果参考图中有多个产品，才可以完整呈现对应数量的多个产品。请严格参考上传的产品白底图：保持产品造型、大小比例和数量逻辑，调整产品和环境光，使其自然融入新场景。该参考图用于控制产品之间的比例；如果有多个产品，会在白底图上放置多个。产品之间互不遮挡，上下前后高低错落，像电商商品陈列一样精致合理。除了墨镜产品之外，其他产品都要落地。所有产品外观严格参考产品白底图，不要凭空生成参考图之外的新产品。

${titleInstructions(fields, "landscape")}

环境为简约的「${fields.environmentScene || ""}」，细节精致但完全不抢主体，背景为简单渐变色，${hasTitle(fields) ? "保证标题突出" : "保证产品主体突出"}。整体青春活泼。${floatingInstructions(fields)}

${robotInstructions(fields)}`;
}

export function buildPrompt(rawFields = {}) {
  const fields = { ...rawFields };
  fields.removeRobot = fields.removeRobot === true;
  for (const key of ["mainTitle", "subTitle", "titleColor", "floatingElement"]) fields[key] = String(fields[key] ?? "").trim();
  return (fields.layout === "landscape" ? buildLandscapePrompt(fields) : buildPortraitPrompt(fields))
    + `\n\n图1产品白底图是整张画面唯一的相机视角依据，保持产品在图1中的朝向、俯仰关系，以及顶部、侧面等可见面的比例；场景、展台、接触阴影${fields.removeRobot ? "" : "和机器人"}均适配产品的现有机位${fields.removeRobot ? "" : "，其他参考图仅提供角色造型，不参与决定相机视角"}；白底图为俯拍时，整个场景保持相应俯拍，为仰拍时，整个场景保持相应低机位仰拍，不为展示展台顶面而改变机位；仅当图1中多个产品自身的透视明显不一致时，不采用本条机位约束。`;
}

