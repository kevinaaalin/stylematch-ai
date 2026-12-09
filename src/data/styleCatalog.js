export const STYLE_CATALOG_VERSION = "stylematch.style-catalog.v2.taiwan20";

const style = (id, name, aliases, summary, palette, materials, keywords, prompt) => ({
  id, name, aliases, summary, palette, materials, keywords, prompt,
  negative_prompt: "avoid distorted architecture, duplicated furniture, impossible circulation, warped doors and windows, text, logo, watermark, low resolution",
});

export const STYLE_CATALOG = [
  style("modern", "現代風", ["現代簡約", "現代主義"], "俐落線條、開放格局與機能整合。", ["白", "灰", "黑", "暖木色"], ["木皮", "石材", "玻璃", "金屬"], ["俐落", "開放", "機能", "簡潔"], "modern interior, clean lines, open layout, functional storage, neutral palette, warm wood accents"),
  style("scandinavian", "北歐風", ["北歐自然", "北歐簡約"], "自然採光、淺木色與舒適實用。", ["米白", "淺灰", "淺木色", "霧藍"], ["淺色木材", "棉麻", "羊毛", "霧面塗料"], ["自然光", "淺木", "舒適", "清爽"], "scandinavian interior, abundant daylight, pale wood, soft textiles, calm functional furniture"),
  style("minimalist", "極簡風格", ["極簡風", "極簡主義", "簡約風"], "減法設計、純粹比例與隱藏收納。", ["白", "灰", "米色", "黑"], ["微水泥", "木皮", "玻璃", "霧面金屬"], ["留白", "純粹", "隱藏收納", "無裝飾"], "minimalist interior, precise proportions, seamless surfaces, concealed storage, restrained neutral colors"),
  style("industrial", "工業風", ["Loft風", "工業Loft"], "裸露結構、粗獷材質與深色金屬。", ["炭黑", "水泥灰", "鏽紅", "深木色"], ["清水模", "紅磚", "黑鐵", "舊木"], ["裸露管線", "粗獷", "黑鐵", "紅磚"], "industrial loft interior, exposed structure, concrete, black steel, aged timber, dramatic practical lighting"),
  style("cream", "奶油風", ["奶油系", "奶油極簡"], "低彩度奶白與燕麥色、圓弧牆角、霧面材質及柔軟織品形成溫暖包覆感。", ["奶油白", "燕麥色", "米杏", "淺棕"], ["藝術塗料", "淺木", "Bouclé織品", "洞石"], ["奶白層次", "圓弧", "霧面", "柔和漫射光"], "authentic cream style interior, layered milky ivory and oatmeal palette, rounded wall corners and arches, matte limewash, pale oak, boucle and linen, sculptural curved furniture, diffused natural light, not plain white minimalist"),
  style("british", "英式風格", ["英倫風", "英式古典"], "沉穩木作、格紋與典雅收藏氛圍。", ["墨綠", "酒紅", "深木色", "米色"], ["胡桃木", "皮革", "黃銅", "格紋織品"], ["英倫", "壁爐", "格紋", "書房"], "British interior, dark timber, leather, plaid textiles, classic library atmosphere, warm layered lighting"),
  style("light_luxury", "輕奢風格", ["輕奢風", "現代輕奢"], "精緻石材、金屬細節與柔和燈光，在現代比例中呈現克制的高級感。", ["米白", "暖灰", "香檳金", "深棕"], ["石材", "金屬", "皮革", "木皮"], ["精緻", "石材", "金屬細節", "克制奢華"], "light luxury interior, refined contemporary proportions, subtle marble, brushed champagne metal, tailored upholstery, premium cabinetry, warm layered lighting, restrained sophistication"),
  style("european_classic", "歐式古典風格", ["古典風格", "歐式古典風", "新古典風", "歐洲古典", "新古典主義", "現代古典", "classic"], "古典比例、對稱秩序與線板層次，可由精緻簡化延伸至華美表現。", ["象牙白", "暖灰", "金色", "深木色"], ["線板", "石材", "木作", "金屬"], ["對稱", "線板", "優雅", "古典"], "classical interior, balanced symmetry, elegant wall moulding, refined stone and timber, restrained ornamental details"),
  style("art_deco", "裝飾藝術風", ["Art Deco", "裝飾派藝術"], "幾何秩序、強烈對比與戲劇性奢華。", ["黑", "金", "祖母綠", "象牙白"], ["黃銅", "鏡面", "大理石", "絲絨"], ["幾何", "對比", "奢華", "拱形"], "Art Deco interior, bold geometry, black and brass contrast, polished stone, velvet, glamorous symmetry"),
  style("new_oriental", "新東方風", ["現代東方", "新中式"], "東方意境以現代比例與簡練語彙呈現。", ["墨色", "米白", "茶褐", "黛綠"], ["木格柵", "石材", "金屬", "織品"], ["東方", "框景", "留白", "現代"], "new oriental interior, contemporary Asian restraint, framed views, timber screens, ink-inspired palette"),
  style("humanistic", "人文風", ["人文自然", "人文住宅"], "書卷氣、自然素材與生活收藏形成溫度。", ["暖白", "木色", "橄欖綠", "灰褐"], ["木材", "棉麻", "陶器", "手工磚"], ["書香", "收藏", "溫潤", "生活感"], "humanistic interior, warm timber, books and art collection, tactile craft, lived-in calm atmosphere"),
  style("japanese", "日式禪風", ["日式風", "日式無印", "和風", "japandi", "侘寂風", "侘寂", "Wabi-Sabi"], "低矮尺度、自然木質、安靜留白與適度不完美質感。", ["米白", "原木色", "土色", "灰綠"], ["原木", "灰泥", "和紙", "天然石"], ["低矮", "留白", "自然", "質樸"], "Japanese Zen interior, low furniture, natural timber, imperfect plaster, orderly storage, serene daylight"),
  style("mediterranean", "地中海風", ["南法地中海風", "南法風", "現代地中海風", "普羅旺斯風"], "明亮礦物塗料、淺色石材與室內外相連的地中海生活感。", ["暖白", "砂岩色", "陶土色", "橄欖綠"], ["礦物塗料", "淺色石灰岩", "白橡木", "亞麻"], ["地中海", "拱形", "當代", "室內外連結"], "contemporary Mediterranean interior, mineral plaster, pale limestone, white oak, linen, terracotta and olive accents, elegant arches"),
  style("french", "法式風格", ["法式風", "現代法式"], "巴黎公寓比例、細緻雕花線板、高挑門窗與人字拼木地板形成輕盈優雅的法式氣質。", ["象牙白", "灰米", "淺木色", "霧金"], ["細緻線板", "石材壁爐", "人字拼木地板", "黃銅"], ["巴黎公寓", "高挑門窗", "人字拼", "輕盈曲線"], "contemporary Parisian French apartment, Haussmann proportions, tall French windows and double doors, delicate ornamental boiserie, pale herringbone parquet, slender curved furniture, antique marble mantelpiece, airy ivory palette, not American suburban"),
  style("avant_garde", "前衛風", ["前衛設計", "實驗風格"], "大膽幾何、雕塑量體與實驗材質建立鮮明空間個性。", ["黑", "白", "高彩度重點色", "金屬色"], ["特殊塗料", "金屬", "玻璃", "複合材"], ["前衛", "雕塑", "實驗", "幾何"], "avant-garde interior architecture, bold sculptural geometry, experimental but buildable materials, dramatic focal lighting"),
  style("country", "鄉村風", ["田園風", "美式鄉村"], "樸實木作、舒適織品與家庭聚會感。", ["奶白", "木色", "磚紅", "霧綠"], ["實木", "文化石", "棉麻", "陶磚"], ["溫馨", "木作", "田園", "家庭"], "country interior, warm solid wood, farmhouse details, comfortable textiles, welcoming family atmosphere"),
  style("american", "美式風格", ["美式風", "現代美式"], "暖白線板、壁爐、對稱櫃體與舒適厚實家具構成明亮大器的住宅氛圍。", ["暖白", "淺灰", "海軍藍", "暖木色"], ["白色木作線板", "木地板", "布藝", "石材壁爐"], ["白色線板", "壁爐", "對稱", "舒適"], "bright refined American interior, warm white wall panelling and wainscoting, traditional white fireplace mantel, symmetrical built-in cabinetry, warm oak flooring, tailored comfortable furniture, light and airy, minimal dark wood"),
  style("resort_villa", "度假別墅風", ["Villa度假風", "度假宅風"], "寬闊開放、室內外連結與高舒適度。", ["沙色", "白", "木色", "植栽綠"], ["天然石", "柚木", "藤編", "亞麻"], ["度假", "開放", "景觀", "舒適"], "resort villa interior, expansive indoor outdoor living, natural stone and timber, relaxed luxury"),
  style("artistic_eclectic", "藝術混搭風", ["藝術混搭", "Eclectic風"], "以藝術品與跨風格家具建立個性秩序。", ["中性色", "藝術亮色", "黑", "木色"], ["藝術塗料", "木材", "金屬", "多樣織品"], ["藝術", "混搭", "個性", "收藏"], "artistic eclectic interior, curated art collection, mixed eras, controlled color accents, balanced expression"),
  style("retro", "復古風", ["懷舊風", "Vintage風"], "年代色彩、經典家具與懷舊細節再詮釋。", ["芥末黃", "橄欖綠", "磚紅", "胡桃木色"], ["胡桃木", "花磚", "黃銅", "復古玻璃"], ["懷舊", "年代", "經典家具", "復古"], "retro interior, mid-century silhouettes, walnut, nostalgic colors, vintage glass and brass details"),
];

export const STYLE_KEYS = STYLE_CATALOG.map(({ id }) => id);
export const STYLE_LABELS = Object.fromEntries(STYLE_CATALOG.map(({ id, name }) => [id, name]));
const lookup = new Map();
STYLE_CATALOG.forEach((item) => [item.id, item.name, ...item.aliases].forEach((value) => lookup.set(String(value).trim().toLowerCase(), item.id)));
Object.entries({ chinese_classic: "new_oriental", boutique_hotel: "modern", loft: "industrial", neoclassical: "european_classic", wabi_sabi: "japanese", south_french_mediterranean: "mediterranean", tropical: "resort_villa", bohemian: "artistic_eclectic", biophilic: "scandinavian", futurism: "avant_garde", coastal: "mediterranean", moroccan: "artistic_eclectic", chill: "humanistic", gallery: "minimalist" })
  .forEach(([legacy, canonical]) => lookup.set(legacy, canonical));

export function normalizeStyleId(value, fallback = "modern") {
  return value ? lookup.get(String(value).trim().toLowerCase()) || fallback : fallback;
}

export function getStyleById(value) {
  const id = normalizeStyleId(value);
  return STYLE_CATALOG.find((item) => item.id === id) || STYLE_CATALOG[0];
}
