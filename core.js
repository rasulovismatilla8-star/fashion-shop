/* =========================================================
   MOON — общее ядро для всех страниц:
   настройки (язык/валюта), переводы, каталог, корзина,
   шапка/подвал/меню/настройки, иллюстрации товаров.
   ========================================================= */
(function () {
  const RATE = 12800; // 1 USD → UZS (условный курс для эскиза)
  const FREE_FROM = 150; // бесплатная доставка от, USD
  const DELIVERY = { courier: 4, pickup: 0, post: 3 }; // USD
  const LANGS = { ru: "Русский", uz: "Oʻzbekcha", en: "English" };
  const SIZES = ["XS", "S", "M", "L", "XL", "XXL"];

  /* ---------- безопасное хранилище ---------- */
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } },
    set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} },
  };

  /* ---------- настройки ---------- */
  const settings = Object.assign({ lang: "ru", cur: "UZS" }, store.get("moon-settings", {}));
  if (!window.I18N[settings.lang]) settings.lang = "ru";
  if (!["UZS", "USD"].includes(settings.cur)) settings.cur = "UZS";
  const listeners = [];

  function t(key, vars) {
    let s = window.I18N[settings.lang][key];
    if (s == null) s = window.I18N.ru[key];
    if (s == null) return key;
    if (vars) s = s.replace(/\{(\w+)\}/g, (m, k) => (vars[k] != null ? vars[k] : m));
    return s;
  }

  const group = (n, sep) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, sep);
  function money(usd) {
    const sep = settings.lang === "en" ? "," : " ";
    if (settings.cur === "USD") {
      const v = Math.round(usd * 100) / 100;
      const [i, d] = (v % 1 ? v.toFixed(2) : String(v)).split(".");
      return "$" + group(i, sep) + (d ? "." + d : "");
    }
    const v = Math.round((usd * RATE) / 1000) * 1000;
    return group(v, sep) + " " + t("cur.uzs");
  }

  function update(patch) {
    Object.assign(settings, patch);
    store.set("moon-settings", settings);
    applyI18n();
    renderChrome();
    listeners.forEach((fn) => fn());
  }

  /* ---------- каталог (заглушки) ---------- */
  const PRODUCTS = [
    { id: "selene", gender: "f", cat: "top", usd: 59, color: "#e9e4d6", art: "shirt", fabric: "cotton", tag: "new",
      sizes: ["XS", "S", "M", "L", "XL"], fit: { type: "top", top: 1, bottom: -0.12, sleeve: 0.95, ease: { bust: 10, waist: 11, hips: 10, upperarm: 8 }, stretch: 0 },
      name: { ru: "Рубашка Selene", uz: "Selene koʻylak", en: "Selene Shirt" },
      desc: { ru: "Полуприлегающая рубашка из хлопкового поплина. Чистая линия плеча, длинный рукав, скрытая планка.",
              uz: "Paxta poplinidan yarim yopishgan bichimli koʻylak. Toza yelka chizigʻi, uzun yeng, yashirin tugmalar.",
              en: "A semi-fitted shirt in cotton poplin. Clean shoulder line, long sleeves, concealed placket." } },
    { id: "eclipse", gender: "f", cat: "top", usd: 35, color: "#26262f", art: "cami", fabric: "satin",
      sizes: ["XS", "S", "M", "L"], fit: { type: "top", top: 0.7, bottom: -0.05, sleeve: 0, straps: true, ease: { bust: 4, waist: 7, hips: 5 }, stretch: 2 },
      name: { ru: "Топ Eclipse", uz: "Eclipse top", en: "Eclipse Camisole" },
      desc: { ru: "Шёлковый топ на тонких бретелях. Слой под жакет или самостоятельная вещь для вечера.",
              uz: "Ingichka bogʻichli ipak top. Jaket ostiga yoki kechki kiyim sifatida.",
              en: "A silk camisole on fine straps. Layer it under a jacket or wear it alone for the evening." } },
    { id: "crater", gender: "m", cat: "top", usd: 69, color: "#8f8a7e", art: "sweater", fabric: "knit",
      sizes: ["S", "M", "L", "XL", "XXL"], fit: { type: "top", top: 1, bottom: -0.1, sleeve: 0.97, knit: true, ease: { bust: 18, waist: 22, hips: 14, upperarm: 12 }, stretch: 4 },
      name: { ru: "Свитер Crater", uz: "Crater sviter", en: "Crater Sweater" },
      desc: { ru: "Объёмный свитер плотной вязки с фактурой лунной поверхности. Шерсть мериноса.",
              uz: "Oy yuzasi teksturasidagi qalin toʻqilgan keng sviter. Merinos junidan.",
              en: "A chunky knit sweater with a lunar-surface texture. Merino wool." } },
    { id: "mare", gender: "m", cat: "top", usd: 52, color: "#c9b79a", art: "shirt", fabric: "linen", tag: "new",
      sizes: ["XS", "S", "M", "L", "XL"], fit: { type: "top", top: 1, bottom: -0.08, sleeve: 0.3, ease: { bust: 14, waist: 16, hips: 12, upperarm: 10 }, stretch: 0 },
      name: { ru: "Рубашка Mare", uz: "Mare koʻylak", en: "Mare Shirt" },
      desc: { ru: "Льняная рубашка с коротким рукавом и отложным воротником. Фактурное полотно, свободный крой.",
              uz: "Kalta yengli, qaytarma yoqali zigʻir koʻylak. Fakturali mato, erkin bichim.",
              en: "A short-sleeved linen shirt with a camp collar. Textured cloth, relaxed cut." } },
    { id: "orbit", gender: "f", cat: "bottom", usd: 55, color: "#2d3240", art: "pants", fabric: "wool", tag: "hit",
      sizes: ["XS", "S", "M", "L", "XL"], fit: { type: "pants", rise: "high", silhouette: "wide", length: "full", ease: { waist: 2, hips: 8, thigh: 20 }, stretch: 0 },
      name: { ru: "Брюки Orbit", uz: "Orbit shim", en: "Orbit Trousers" },
      desc: { ru: "Широкие брюки с высокой посадкой и стрелками. Струящаяся костюмная ткань.",
              uz: "Baland belli, dazmol chiziqli keng shim. Oqib turuvchi kostyumbop mato.",
              en: "High-waisted wide-leg trousers with pressed creases. Fluid suiting fabric." } },
    { id: "regolith", gender: "m", cat: "bottom", usd: 49, color: "#3d4a66", art: "jeans", fabric: "denim",
      sizes: ["XS", "S", "M", "L", "XL", "XXL"], fit: { type: "pants", rise: "mid", silhouette: "straight", length: "regular", ease: { waist: 1, hips: 3, thigh: 4 }, stretch: 3 },
      name: { ru: "Джинсы Regolith", uz: "Regolith jinsi", en: "Regolith Jeans" },
      desc: { ru: "Прямые джинсы из плотного денима. Классическая пятикарманка, средняя посадка.",
              uz: "Qalin denimdan toʻgʻri bichimli jinsi. Klassik besh choʻntakli, oʻrta bel.",
              en: "Straight-leg jeans in heavy denim. Classic five-pocket, mid rise." } },
    { id: "dune", gender: "m", cat: "bottom", usd: 58, color: "#7a5a3c", art: "pants", fabric: "corduroy",
      sizes: ["XS", "S", "M", "L", "XL", "XXL"], fit: { type: "pants", rise: "high", silhouette: "straight", length: "regular", ease: { waist: 2, hips: 6, thigh: 9 }, stretch: 1 },
      name: { ru: "Брюки Dune", uz: "Dune shim", en: "Dune Trousers" },
      desc: { ru: "Прямые вельветовые брюки с высокой посадкой. Мягкий рубчик, тёплый оттенок.",
              uz: "Baland belli toʻgʻri velvet shim. Yumshoq yoʻl-yoʻl mato, iliq rang.",
              en: "Straight high-rise corduroy trousers. Soft wale, warm shade." } },
    { id: "tide", gender: "f", cat: "bottom", usd: 45, color: "#7a6aa0", art: "skirt", fabric: "cotton",
      sizes: ["XS", "S", "M", "L"], fit: { type: "skirt", skirt: 0.45, flare: 0.45, ease: { waist: 2, hips: 10 }, stretch: 0 },
      name: { ru: "Юбка Tide", uz: "Tide yubka", en: "Tide Skirt" },
      desc: { ru: "Юбка-трапеция до колена с мягкими складками. Двигается вместе с вами, как прилив.",
              uz: "Yumshoq burmali, tizzagacha trapetsiya yubka. Suv koʻtarilishi kabi siz bilan harakatlanadi.",
              en: "A knee-length A-line skirt with soft pleats. It moves with you, like the tide." } },
    { id: "nocturne", gender: "f", cat: "dress", usd: 109, color: "#1a2445", art: "dress", fabric: "satin", tag: "new",
      sizes: ["XS", "S", "M", "L"], fit: { type: "dress", top: 0.7, straps: true, skirt: 0.72, flare: 0.3, ease: { bust: 6, waist: 10, hips: 9 }, stretch: 1 },
      name: { ru: "Платье Nocturne", uz: "Nocturne libos", en: "Nocturne Dress" },
      desc: { ru: "Платье-комбинация миди цвета полуночного неба. Вискоза с атласным блеском.",
              uz: "Yarim tun osmoni rangidagi midi kombinatsiya libos. Atlas yaltiroqli viskoza.",
              en: "A midi slip dress the colour of the midnight sky. Viscose with a satin sheen." } },
    { id: "halo", gender: "f", cat: "dress", usd: 89, color: "#d9c8ad", art: "dress2", fabric: "cotton",
      sizes: ["XS", "S", "M", "L", "XL"], fit: { type: "dress", top: 0.98, sleeve: 0.32, skirt: 0.5, flare: 0.6, ease: { bust: 7, waist: 5, hips: 14, upperarm: 6 }, stretch: 0 },
      name: { ru: "Платье Halo", uz: "Halo libos", en: "Halo Dress" },
      desc: { ru: "Платье с коротким рукавом и расклешённой юбкой. Цвет — шампань в лунном свете.",
              uz: "Kalta yengli, kengayuvchi etakli libos. Rangi — oy nuridagi shampan.",
              en: "A short-sleeved dress with a flared skirt. Champagne in moonlight." } },
    { id: "umbra", gender: "f", cat: "dress", usd: 119, color: "#4a1626", art: "dress2", fabric: "velvet", tag: "limited",
      sizes: ["XS", "S", "M", "L"], fit: { type: "dress", top: 1, sleeve: 0.95, skirt: 0.4, flare: 0.25, ease: { bust: 6, waist: 6, hips: 8, upperarm: 5 }, stretch: 2 },
      name: { ru: "Платье Umbra", uz: "Umbra libos", en: "Umbra Dress" },
      desc: { ru: "Бархатное платье с длинным рукавом, длина выше колена. Глубокий винный цвет.",
              uz: "Uzun yengli baxmal libos, tizzadan yuqori. Toʻq vino rangi.",
              en: "A long-sleeved velvet dress, above the knee. Deep wine colour." } },
    { id: "nova", gender: "f", cat: "outer", usd: 139, color: "#6b6258", art: "coat", fabric: "tweed", tag: "new",
      sizes: ["XS", "S", "M", "L", "XL"], fit: { type: "coat", top: 1, sleeve: 1, skirt: 0.1, flare: 0.03, ease: { bust: 12, waist: 12, hips: 10, upperarm: 9 }, stretch: 0 },
      name: { ru: "Жакет Nova", uz: "Nova jaket", en: "Nova Blazer" },
      desc: { ru: "Однобортный жакет из твида «ёлочка». Лацканы, две пуговицы, длина до бедра.",
              uz: "«Archa» naqshli tviddan bir qatorli jaket. Latskanlar, ikki tugma, songacha uzunlik.",
              en: "A single-breasted herringbone tweed blazer. Notch lapels, two buttons, hip length." } },
    { id: "meteor", gender: "m", cat: "outer", usd: 219, color: "#1c1b1d", art: "coat", fabric: "leather", tag: "hit",
      sizes: ["S", "M", "L", "XL"], fit: { type: "coat", top: 1, sleeve: 1, skirt: -0.1, flare: 0, ease: { bust: 14, waist: 16, hips: 12, upperarm: 10 }, stretch: 0 },
      name: { ru: "Куртка Meteor", uz: "Meteor kurtka", en: "Meteor Jacket" },
      desc: { ru: "Короткая кожаная куртка с отложным воротником. Плотная кожа с выраженной мереёй.",
              uz: "Qaytarma yoqali kalta charm kurtka. Aniq naqshli qalin charm.",
              en: "A cropped leather jacket with a lay-down collar. Heavy leather with a pronounced grain." } },
    { id: "apogee", gender: "m", cat: "outer", usd: 189, color: "#8a7f70", art: "coat", fabric: "coating", tag: "limited",
      sizes: ["S", "M", "L", "XL"], fit: { type: "coat", top: 1, sleeve: 1, skirt: 0.62, flare: 0.12, ease: { bust: 18, waist: 20, hips: 18, upperarm: 12 }, stretch: 0 },
      name: { ru: "Пальто Apogee", uz: "Apogee palto", en: "Apogee Coat" },
      desc: { ru: "Длинное двубортное пальто из плотного драпа с кашемиром. Широкие лацканы, шесть пуговиц.",
              uz: "Jun va kashemirdan uzun palto. Keng yoqa, ikki qatorli tugmalar.",
              en: "A long wool-cashmere coat. Wide lapels, double-breasted closure." } },
    { id: "perigee", gender: "f", cat: "outer", usd: 159, color: "#c4b394", art: "trench", fabric: "twill",
      sizes: ["XS", "S", "M", "L", "XL"], fit: { type: "coat", top: 1, sleeve: 1, skirt: 0.58, flare: 0.2, belt: true, ease: { bust: 16, waist: 12, hips: 16, upperarm: 11 }, stretch: 0 },
      name: { ru: "Тренч Perigee", uz: "Perigee trench", en: "Perigee Trench" },
      desc: { ru: "Классический тренч с поясом. Водоотталкивающий хлопок, длина ниже колена.",
              uz: "Kamarli klassik trench. Suv oʻtkazmaydigan paxta, tizzadan pastgacha.",
              en: "A classic belted trench. Water-repellent cotton, below-the-knee length." } },
    { id: "aurora", gender: "f", cat: "top", usd: 64, color: "#c99a9e", art: "sweater", fabric: "knit", tag: "new",
      sizes: ["XS", "S", "M", "L", "XL"], fit: { type: "top", top: 1, bottom: -0.06, sleeve: 0.97, knit: true, ease: { bust: 14, waist: 16, hips: 12, upperarm: 10 }, stretch: 4 },
      name: { ru: "Джемпер Aurora", uz: "Aurora jemper", en: "Aurora Jumper" },
      desc: { ru: "Мягкий джемпер с V-образным вырезом. Пыльно-розовый, мериносовая шерсть.",
              uz: "V-yoqali yumshoq jemper. Changsimon pushti, merinos juni.",
              en: "A soft V-neck jumper. Dusty rose, merino wool." } },
    { id: "vega", gender: "f", cat: "bottom", usd: 52, color: "#7d93b5", art: "jeans", fabric: "denim",
      sizes: ["XS", "S", "M", "L", "XL"], fit: { type: "pants", rise: "mid", silhouette: "straight", length: "regular", ease: { waist: 1, hips: 3, thigh: 5 }, stretch: 3 },
      name: { ru: "Джинсы Vega", uz: "Vega jinsi", en: "Vega Jeans" },
      desc: { ru: "Прямые женские джинсы светлой стирки. Средняя посадка — чуть ниже пупка, плотный деним.",
              uz: "Och rangli toʻgʻri ayollar jinsisi. Oʻrta bel — kindikdan biroz pastda, qalin denim.",
              en: "Straight women's jeans in a light wash. Mid rise, just below the navel, sturdy denim." } },
    { id: "lyra", gender: "f", cat: "bottom", usd: 49, color: "#23283a", art: "skinny", fabric: "denim", tag: "new",
      sizes: ["XS", "S", "M", "L", "XL"], fit: { type: "pants", rise: "high", silhouette: "slim", length: "cropped", ease: { waist: 0, hips: 0, thigh: 0 }, stretch: 8 },
      name: { ru: "Джинсы-скинни Lyra", uz: "Lyra skinni jinsi", en: "Lyra Skinny Jeans" },
      desc: { ru: "Облегающие джинсы-скинни из стрейч-денима тёмной стирки. Высокая посадка, длина до щиколотки.",
              uz: "Toʻq rangli streych-denimdan tor skinni jinsi. Baland bel, toʻpiqqacha.",
              en: "Stretch-denim skinny jeans in a dark rinse. High rise, ankle length." } },
    { id: "ceres", gender: "f", cat: "bottom", usd: 62, color: "#6f88ad", art: "baggy", fabric: "denim", tag: "hit",
      sizes: ["XS", "S", "M", "L", "XL"], fit: { type: "pants", rise: "low", silhouette: "wide", length: "full", ease: { waist: 3, hips: 10, thigh: 24 }, stretch: 0 },
      name: { ru: "Бэгги-джинсы Ceres", uz: "Ceres begi jinsi", en: "Ceres Baggy Jeans" },
      desc: { ru: "Широкие бэгги-джинсы средней стирки. Низкая посадка, свободная штанина до пола.",
              uz: "Oʻrta rangli keng begi jinsi. Past bel, polgacha erkin poycha.",
              en: "Mid-wash baggy jeans. Low rise, roomy legs that fall to the floor." } },
    { id: "phoebe", gender: "f", cat: "bottom", usd: 58, color: "#4c6189", art: "flare", fabric: "denim",
      sizes: ["XS", "S", "M", "L", "XL"], fit: { type: "pants", rise: "high", silhouette: "flare", length: "full", ease: { waist: 1, hips: 3, thigh: 4 }, stretch: 4 },
      name: { ru: "Джинсы-клёш Phoebe", uz: "Phoebe klyosh jinsi", en: "Phoebe Flare Jeans" },
      desc: { ru: "Джинсы-клёш: по фигуре до колена, расширяются книзу. Высокая посадка, стрейч.",
              uz: "Klyosh jinsi: tizzagacha qomatga mos, pastga kengayadi. Baland bel, streych.",
              en: "Flared jeans: fitted to the knee, widening below. High rise, stretch." } },
    { id: "callisto", gender: "m", cat: "bottom", usd: 54, color: "#2a2b31", art: "skinny", fabric: "denim", tag: "new",
      sizes: ["S", "M", "L", "XL", "XXL"], fit: { type: "pants", rise: "mid", silhouette: "slim", length: "regular", ease: { waist: 0, hips: 1, thigh: 1 }, stretch: 7 },
      name: { ru: "Джинсы-скинни Callisto", uz: "Callisto skinni jinsi", en: "Callisto Skinny Jeans" },
      desc: { ru: "Чёрные мужские скинни из стрейч-денима. Средняя посадка, узкая штанина.",
              uz: "Streych-denimdan qora erkaklar skinni jinsisi. Oʻrta bel, tor poycha.",
              en: "Black men's skinny jeans in stretch denim. Mid rise, narrow leg." } },
    { id: "triton", gender: "m", cat: "bottom", usd: 66, color: "#8ea4c4", art: "baggy", fabric: "denim", tag: "hit",
      sizes: ["S", "M", "L", "XL", "XXL"], fit: { type: "pants", rise: "low", silhouette: "wide", length: "stacked", ease: { waist: 3, hips: 10, thigh: 26 }, stretch: 0 },
      name: { ru: "Бэгги-джинсы Triton", uz: "Triton begi jinsi", en: "Triton Baggy Jeans" },
      desc: { ru: "Мужские бэгги светлой стирки в стиле 90-х. Низкая посадка, широкая штанина с заломами внизу.",
              uz: "90-yillar uslubidagi och rangli erkaklar begi jinsisi. Past bel, keng poycha.",
              en: "Light-wash men's baggy jeans with a 90s feel. Low rise, wide legs that stack at the hem." } },
    { id: "zenith", gender: "m", cat: "top", usd: 62, color: "#a9bfd8", art: "shirt", fabric: "cotton", tag: "new",
      sizes: ["S", "M", "L", "XL", "XXL"], fit: { type: "top", top: 1, bottom: -0.12, sleeve: 0.95, ease: { bust: 12, waist: 14, hips: 10, upperarm: 9 }, stretch: 0 },
      name: { ru: "Рубашка Zenith", uz: "Zenith koʻylak", en: "Zenith Shirt" },
      desc: { ru: "Мужская рубашка из хлопка оксфорд. Голубая, классический воротник, длинный рукав.",
              uz: "Oksford paxtasidan erkaklar koʻylagi. Havorang, klassik yoqa, uzun yeng.",
              en: "A men's Oxford cotton shirt. Pale blue, classic collar, long sleeves." } },
    { id: "kepler", gender: "m", cat: "bottom", usd: 57, color: "#b8a27c", art: "pants", fabric: "twill",
      sizes: ["S", "M", "L", "XL", "XXL"], fit: { type: "pants", rise: "mid", silhouette: "tapered", length: "regular", ease: { waist: 2, hips: 6, thigh: 8 }, stretch: 1 },
      name: { ru: "Чиносы Kepler", uz: "Kepler chinos", en: "Kepler Chinos" },
      desc: { ru: "Прямые мужские чиносы из хлопкового твила. Песочный цвет.",
              uz: "Paxta tvilidan toʻgʻri erkaklar chinosi. Qum rangi.",
              en: "Straight men's chinos in cotton twill. Sand colour." } },
    { id: "titan", gender: "m", cat: "bottom", usd: 74, color: "#4b4d52", art: "pants", fabric: "wool",
      sizes: ["S", "M", "L", "XL", "XXL"], fit: { type: "pants", rise: "mid", silhouette: "straight", length: "full", ease: { waist: 2, hips: 7, thigh: 11 }, stretch: 0 },
      name: { ru: "Брюки Titan", uz: "Titan shim", en: "Titan Trousers" },
      desc: { ru: "Классические мужские брюки из шерсти. Графитовый цвет, прямой крой.",
              uz: "Jundan klassik erkaklar shimi. Grafit rangi, toʻgʻri bichim.",
              en: "Classic men's wool trousers. Graphite grey, straight cut." } },
    { id: "carina", gender: "f", cat: "bottom", usd: 56, color: "#a4b6d0", art: "mom", fabric: "denim", tag: "new",
      sizes: ["XS", "S", "M", "L", "XL"], fit: { type: "pants", rise: "high", silhouette: "tapered", length: "cropped", ease: { waist: 1, hips: 6, thigh: 10 }, stretch: 1 },
      name: { ru: "Мом-джинсы Carina", uz: "Carina mom jinsi", en: "Carina Mom Jeans" },
      desc: { ru: "Мом-джинсы светлой стирки: высокая посадка на талии, свободные в бёдрах, зауженные к низу. Длина до щиколотки.",
              uz: "Och rangli mom jinsi: belda baland, sonlarda erkin, pastga torayadi. Toʻpiqqacha.",
              en: "Light-wash mom jeans: high rise at the waist, roomy through the hips, tapered to an ankle-length hem." } },
    { id: "mira", gender: "f", cat: "bottom", usd: 64, color: "#d6cab2", art: "relaxed", fabric: "linen",
      sizes: ["XS", "S", "M", "L", "XL"], fit: { type: "pants", rise: "mid", silhouette: "relaxed", length: "full", ease: { waist: 2, hips: 9, thigh: 14 }, stretch: 0 },
      name: { ru: "Брюки Mira", uz: "Mira shim", en: "Mira Trousers" },
      desc: { ru: "Свободные льняные брюки песочного цвета. Средняя посадка, мягкая прямая штанина в пол.",
              uz: "Qum rangli erkin zigʻir shim. Oʻrta bel, polgacha yumshoq toʻgʻri poycha.",
              en: "Relaxed linen trousers in sand. Mid rise, soft straight legs that reach the floor." } },
    { id: "io", gender: "m", cat: "bottom", usd: 59, color: "#56698c", art: "relaxed", fabric: "denim",
      sizes: ["S", "M", "L", "XL", "XXL"], fit: { type: "pants", rise: "mid", silhouette: "relaxed", length: "regular", ease: { waist: 2, hips: 7, thigh: 12 }, stretch: 1 },
      name: { ru: "Джинсы Io", uz: "Io jinsi", en: "Io Jeans" },
      desc: { ru: "Мужские джинсы свободного кроя средней стирки. Средняя посадка, просторные бёдра, прямая штанина.",
              uz: "Oʻrta rangli erkin bichimli erkaklar jinsisi. Oʻrta bel, keng son, toʻgʻri poycha.",
              en: "Men's relaxed-fit jeans in a mid wash. Mid rise, roomy seat and thighs, straight legs." } },
    { id: "lunar", gender: "m", cat: "outer", usd: 169, color: "#25304a", art: "coat", fabric: "wool",
      sizes: ["S", "M", "L", "XL", "XXL"], fit: { type: "coat", top: 1, sleeve: 1, skirt: 0.12, flare: 0.03, ease: { bust: 12, waist: 12, hips: 10, upperarm: 9 }, stretch: 0 },
      name: { ru: "Пиджак Lunar", uz: "Lunar pidjak", en: "Lunar Blazer" },
      desc: { ru: "Однобортный мужской пиджак из шерсти. Тёмно-синий, лацканы, две пуговицы.",
              uz: "Jundan bir qatorli erkaklar pidjagi. Toʻq koʻk, latskanlar, ikki tugma.",
              en: "A single-breasted men's wool blazer. Navy, notch lapels, two buttons." } },
  ];
  const byId = (id) => PRODUCTS.find((p) => p.id === id);
  const pName = (p) => p.name[settings.lang] || p.name.ru;
  const pDesc = (p) => p.desc[settings.lang] || p.desc.ru;

  /* ---------- иллюстрации товаров (SVG-заглушки) ---------- */
  function shade(hex, amt) {
    const n = parseInt(hex.slice(1), 16);
    const c = (v) => Math.max(0, Math.min(255, v + amt));
    return "#" + ((1 << 24) | (c(n >> 16) << 16) | (c((n >> 8) & 255) << 8) | c(n & 255)).toString(16).slice(1);
  }
  const ART = {
    shirt: { body: "M112 70 L132 60 Q150 76 168 60 L188 70 L236 94 L262 252 L236 260 L212 146 L214 334 Q150 344 86 334 L88 146 L64 260 L38 252 L64 94 Z",
      lines: "M132 60 L146 92 L150 334 M168 60 L154 92 M212 146 L206 104 M88 146 L94 104", dots: [[150, 130], [150, 175], [150, 220], [150, 265]] },
    cami: { body: "M118 92 L128 52 L133 52 L139 104 Q150 112 161 104 L167 52 L172 52 L182 92 Q196 132 198 170 L206 318 Q150 330 94 318 L102 170 Q104 132 118 92 Z",
      lines: "M139 104 Q150 120 161 104 M120 200 Q150 210 180 200" },
    sweater: { body: "M108 72 Q150 92 192 72 L240 96 Q258 170 266 262 L238 270 L214 156 L216 318 L84 318 L86 156 L62 270 L34 262 Q42 170 60 96 Z",
      lines: "M124 74 Q150 100 176 74 M86 300 L214 300 M92 306 L92 318 M108 306 L108 318 M124 306 L124 318 M140 306 L140 318 M156 306 L156 318 M172 306 L172 318 M188 306 L188 318 M204 306 L204 318 M240 254 L264 248" },
    pants: { body: "M96 54 L204 54 L230 350 L170 350 L152 150 L148 150 L130 350 L70 350 Z",
      lines: "M96 70 L204 70 M120 80 L104 350 M180 80 L196 350 M150 70 L150 150" },
    jeans: { body: "M100 54 L200 54 L212 350 L166 350 L152 154 L148 154 L134 350 L88 350 Z",
      lines: "M100 70 L200 70 M108 74 Q126 110 140 76 M192 74 Q174 110 160 76 M150 70 L150 154", stitch: true },
    skinny: { body: "M104 54 L196 54 L188 350 L160 350 L152 154 L148 154 L140 350 L112 350 Z",
      lines: "M100 70 L200 70 M108 74 Q126 110 140 76 M192 74 Q174 110 160 76 M150 70 L150 154", stitch: true },
    baggy: { body: "M96 54 L204 54 L242 352 L160 352 L152 160 L148 160 L140 352 L58 352 Z",
      lines: "M100 70 L200 70 M108 74 Q126 110 140 76 M192 74 Q174 110 160 76 M150 70 L150 154", stitch: true },
    flare: { body: "M102 54 L198 54 L190 236 L228 352 L164 352 L156 236 L152 154 L148 154 L144 236 L136 352 L72 352 L110 236 Z",
      lines: "M100 70 L200 70 M108 74 Q126 110 140 76 M192 74 Q174 110 160 76 M150 70 L150 154", stitch: true },
    mom: { body: "M96 54 L204 54 L214 200 L196 350 L162 350 L152 156 L148 156 L138 350 L104 350 L86 200 Z",
      lines: "M96 72 L204 72 M106 76 Q126 112 140 78 M194 76 Q174 112 160 78 M150 72 L150 156 M104 334 L138 334 M162 334 L196 334", stitch: true },
    relaxed: { body: "M96 54 L204 54 L222 352 L164 352 L152 158 L148 158 L136 352 L78 352 Z",
      lines: "M96 70 L204 70 M120 78 L112 352 M180 78 L188 352 M150 70 L150 158" },
    skirt: { body: "M112 74 L188 74 L244 328 Q150 344 56 328 Z",
      lines: "M112 90 L188 90 M130 92 L104 334 M150 92 L150 338 M170 92 L196 334" },
    dress: { body: "M122 46 L128 46 L136 98 Q150 108 164 98 L172 46 L178 46 L186 110 Q176 150 180 172 L232 362 Q150 378 68 362 L120 172 Q124 150 114 110 Z",
      lines: "M120 172 Q150 182 180 172 M150 182 Q140 270 120 366" },
    dress2: { body: "M114 58 L136 52 Q150 66 164 52 L186 58 L216 82 L204 112 L186 104 Q180 150 182 170 L240 356 Q150 372 60 356 L118 170 Q120 150 114 104 L96 112 L84 82 Z",
      lines: "M118 170 Q150 180 182 170 M110 360 L136 182 M190 360 L164 182" },
    coat: { body: "M106 56 L132 46 L150 118 L168 46 L194 56 L238 82 L262 300 L236 306 L214 150 L222 372 L78 372 L86 150 L64 306 L38 300 L62 82 Z",
      lines: "M132 46 L118 120 L150 200 L182 120 L168 46 M150 200 L150 372", dots: [[136, 220], [164, 220], [136, 262], [164, 262]] },
    trench: { body: "M108 56 L132 46 L150 112 L168 46 L192 56 L238 84 L260 300 L236 306 L214 154 L226 374 L74 374 L86 154 L64 306 L40 300 L62 84 Z",
      lines: "M132 46 L116 116 L150 180 L184 116 L168 46 M88 214 L212 214 M88 226 L212 226 M150 180 L150 374", dots: [[150, 220]] },
  };
  let svgSeq = 0;
  function productSVG(p) {
    const a = ART[p.art];
    const id = "g" + svgSeq++;
    const c = p.color, light = shade(c, 34), dark = shade(c, -46);
    const isDark = parseInt(c.slice(1), 16) < 0x555555;
    const line = isDark ? "rgba(255,255,255,.16)" : "rgba(0,0,0,.22)";
    const dots = (a.dots || []).map(([x, y]) => `<circle cx="${x}" cy="${y}" r="3.2" fill="${dark}"/>`).join("");
    return `<svg viewBox="0 0 300 400" xmlns="http://www.w3.org/2000/svg" role="img" aria-label="${pName(p)}">
      <defs>
        <linearGradient id="${id}b" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="${isDark ? "#1d2132" : "#171a24"}"/><stop offset="1" stop-color="#0b0d13"/></linearGradient>
        <linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${light}"/><stop offset=".55" stop-color="${c}"/><stop offset="1" stop-color="${dark}"/></linearGradient>
        <radialGradient id="${id}m" cx=".38" cy=".35" r=".7"><stop offset="0" stop-color="#f3eee0" stop-opacity=".26"/><stop offset="1" stop-color="#f3eee0" stop-opacity="0"/></radialGradient>
      </defs>
      <rect width="300" height="400" fill="url(#${id}b)"/>
      <circle cx="214" cy="104" r="84" fill="url(#${id}m)"/>
      <ellipse cx="150" cy="384" rx="110" ry="8" fill="#000" opacity=".35"/>
      <path d="${a.body}" fill="url(#${id})"/>
      <path d="${a.lines}" fill="none" stroke="${line}" stroke-width="1.6" stroke-linecap="round"/>
      ${a.stitch ? `<path d="${a.body}" fill="none" stroke="#c9a46a" stroke-opacity=".5" stroke-dasharray="3 3" transform="translate(150 200) scale(.96) translate(-150 -200)"/>` : ""}
      ${dots}
      <path d="${a.body}" fill="none" stroke="rgba(255,255,255,.12)"/>
    </svg>`;
  }

  /* ---------- параметры тела и подбор размера ---------- */
  const body = Object.assign({ gender: "f", height: 168, weight: 58, build: "meso", shape: "hourglass", shoes: "sneakers", set: false }, store.get("moon-body", {}));
  function saveBody() { body.set = true; store.set("moon-body", body); }
  function bmi() { const h = body.height / 100; return body.weight / (h * h); }
  /* Размерная сетка MOON — мерки тела (см), на которые рассчитан размер.
     Обхваты — по ГОСТ/ISO 8559 (грудь по выступающим точкам, талия в самом узком месте,
     бёдра по наиболее выступающим точкам ягодиц); shoulder — ширина плеч по спине,
     inseam — длина брюк по внутреннему шву; ru/eu/us — соответствие международным размерам. */
  const SIZE_CHART = {
    f: {
      XS: { bust: 80, waist: 62, hips: 88, upperarm: 25, thigh: 50, shoulder: 36, inseam: 76, ru: "40", eu: "34", us: "2" },
      S: { bust: 84, waist: 66, hips: 92, upperarm: 26, thigh: 52, shoulder: 37, inseam: 77, ru: "42", eu: "36", us: "4" },
      M: { bust: 88, waist: 70, hips: 96, upperarm: 27.5, thigh: 54.5, shoulder: 38, inseam: 78, ru: "44", eu: "38", us: "6" },
      L: { bust: 94, waist: 76, hips: 102, upperarm: 29.5, thigh: 57.5, shoulder: 39.5, inseam: 79, ru: "46–48", eu: "40–42", us: "8–10" },
      XL: { bust: 100, waist: 82, hips: 108, upperarm: 31.5, thigh: 60.5, shoulder: 41, inseam: 80, ru: "50", eu: "44", us: "12" },
      XXL: { bust: 106, waist: 88, hips: 114, upperarm: 33.5, thigh: 63.5, shoulder: 42.5, inseam: 80, ru: "52–54", eu: "46–48", us: "14–16" },
    },
    m: {
      XS: { bust: 86, waist: 72, hips: 88, upperarm: 28, thigh: 50, shoulder: 42, inseam: 81, ru: "44", eu: "44", us: "34" },
      S: { bust: 92, waist: 78, hips: 94, upperarm: 30, thigh: 53, shoulder: 43.5, inseam: 82.5, ru: "46", eu: "46", us: "36" },
      M: { bust: 98, waist: 84, hips: 100, upperarm: 32, thigh: 56, shoulder: 45, inseam: 84, ru: "48–50", eu: "48–50", us: "38–40" },
      L: { bust: 104, waist: 90, hips: 106, upperarm: 34, thigh: 59, shoulder: 46.5, inseam: 85.5, ru: "52", eu: "52", us: "42" },
      XL: { bust: 110, waist: 96, hips: 112, upperarm: 36, thigh: 62, shoulder: 48, inseam: 87, ru: "54–56", eu: "54–56", us: "44–46" },
      XXL: { bust: 116, waist: 102, hips: 118, upperarm: 38, thigh: 65, shoulder: 49.5, inseam: 87, ru: "58", eu: "58", us: "48" },
    },
  };
  const SIZE_HEIGHT = { f: [162, 172], m: [174, 186] }; // рост, на который рассчитаны длины изделий
  const MIN_EASE = { bust: 3, waist: 2, band: 2, hips: 3, upperarm: 2, thigh: 2 };
  const lerp = (a, b, t) => a + (b - a) * t;

  /* Брюки. rise — высота пояса: доля пути «промежность → естественная талия» (как в tools/bake_garments.py);
     band — где сидит пояс по обхвату: доля пути «талия → бёдра» (low-rise сидит на бёдрах, его пояс шире талии).
     length — длина по внутреннему шву относительно сетки (сетка SIZE_CHART.inseam — до пола), см.
     drop — шаговый шов изделия ниже промежности, см. hem — куда должен лечь низ при подгонке длины. */
  const PANTS = {
    rise: { low: 0.64, mid: 0.8, high: 0.97 },
    band: { low: 0.5, mid: 0.27, high: 0.04 },
    silhouettes: ["slim", "straight", "relaxed", "wide", "tapered", "flare"],
    lengths: ["cropped", "regular", "full", "stacked"],
    length: { cropped: -9, regular: -3, full: 0, stacked: 6 },
    drop: { slim: 0.5, straight: 1.5, flare: 1, tapered: 2, relaxed: 2.5, wide: 3 },
  };
  // обувь аватара: толщина подошвы, см (тело в 3D приподнимается на неё)
  const SHOES = { none: { sole: 0 }, sneakers: { sole: 2.6 }, shoes: { sole: 1.8 } };
  const soleOf = (shoes) => (SHOES[shoes] || SHOES.none).sole;
  const r1 = (x) => Math.round(x * 10) / 10;

  // Длина брюк на конкретном теле. Высоты — в см от пола под босой стопой (подошва обуви ниже нуля).
  // tailor — подшить под рост и обувь, сохранив задуманную длину модели.
  function pantsHem(p, size, meas, gender, opt = {}) {
    const f = p.fit || {}, chart = (SIZE_CHART[p.gender || gender] || SIZE_CHART.f)[size] || SIZE_CHART.f.M;
    const sole = soleOf(opt.shoes), crotch = meas.inseam, ankle = meas.ankleHeight || meas.height * 0.043;
    const drop = PANTS.drop[f.silhouette] ?? 1.5, style = f.length || "regular";
    const target = { cropped: ankle + 3, regular: 1, full: -sole + 0.8, stacked: -sole - 6 }[style];
    const std = chart.inseam + (PANTS.length[style] || 0);
    const inseam = r1(opt.tailor ? crotch - drop - target : std);
    const hemY = crotch - drop - inseam;
    let status, amount = 0;
    if (hemY <= -sole - 2) { status = "stack"; amount = -sole - hemY; }
    else if (hemY <= -sole + 2) status = "floor";
    else if (hemY <= ankle - 2) status = "shoe";
    else if (hemY <= ankle + 1.5) status = "ankle";
    else { status = "cropped"; amount = hemY - ankle; }
    return { inseam, std: r1(std), body: r1(crotch), hemY: r1(hemY), drop, status, amount: r1(amount), tailored: !!opt.tailor };
  }
  // на сколько пояс ниже естественной талии, см
  const riseBelowWaist = (p, meas) => r1((1 - (PANTS.rise[(p.fit || {}).rise] ?? 0.8)) * (meas.rise || 28));

  // Посадка вещи размера size на тело с мерками meas: по каждой мерке — тело, изделие, свобода (см)
  function sizeFit(p, size, meas, gender, opt) {
    const chart = (SIZE_CHART[p.gender || gender] || SIZE_CHART.f)[size];
    const ease = (p.fit && p.fit.ease) || {};
    const f = p.fit || {}, pants = f.type === "pants";
    const rows = Object.keys(ease).map((k) => {
      // у брюк пояс сравниваем с обхватом тела там, где он реально сидит (на уровне посадки)
      if (pants && k === "waist") {
        const t = PANTS.band[f.rise] ?? 0.27, b = r1(lerp(meas.waist, meas.hips, t)), garment = r1(lerp(chart.waist, chart.hips, t) + ease.waist);
        return { key: "band", body: b, garment, ease: r1(garment - b), rise: f.rise };
      }
      const garment = r1(chart[k] + ease[k]);
      const b = meas[k];
      return { key: k, body: b, garment, ease: r1(garment - b) };
    });
    const stretch = f.stretch || 0;
    const minE = (k) => MIN_EASE[k] ?? 2;
    const tight = rows.some((r) => r.ease < minE(r.key) - stretch);
    const tooTight = rows.some((r) => r.ease < -stretch - 1);
    const avgExtra = rows.length ? rows.reduce((s, r) => s + (r.ease - (ease[r.key === "band" ? "waist" : r.key] || 0)), 0) / rows.length : 0;
    // длины и ширина плеч: справочно, на выбор размера не влияют
    const info = [];
    const add = (k, garment) => { if (meas[k] > 0) info.push({ key: k, body: meas[k], garment: r1(garment), ease: r1(garment - meas[k]), info: true }); };
    if (f.sleeve > 0 && !pants) add("shoulder", chart.shoulder + ((ease.bust || 0) > 15 ? 3 : (ease.bust || 0) > 9 ? 1.5 : 0.5));
    let hem = null;
    if (pants && meas.inseam > 0) {
      hem = pantsHem(p, size, meas, gender, opt);
      info.push({ key: "inseam", body: hem.body, garment: hem.inseam, ease: r1(hem.inseam - hem.body), info: true });
    }
    return { rows, info, hem, tight, tooTight, fit: tight ? "tight" : avgExtra > 6 ? "loose" : "exact" };
  }

  function recommendFor(p) {
    if (p && body.meas) {
      for (const s of p.sizes) {
        const f = sizeFit(p, s, body.meas, body.gender);
        if (!f.tight) return { size: s, fit: f.fit };
      }
      return { size: p.sizes[p.sizes.length - 1], fit: "tight" };
    }
    const b = bmi();
    let i = b < 18.5 ? 0 : b < 21 ? 1 : b < 24 ? 2 : b < 27 ? 3 : b < 31 ? 4 : 5;
    if (body.height > (body.gender === "m" ? 190 : 178)) i += 1;
    if (body.build === "endo") i += 0.5;
    if (body.build === "ecto") i -= 0.5;
    if (p) {
      const upper = p.cat !== "bottom";
      if (upper && (body.shape === "triangle" || body.shape === "apple")) i += 1;
      if ((!upper || p.cat === "dress") && body.shape === "pear") i += 1;
    }
    const idx = Math.max(0, Math.min(SIZES.length - 1, Math.round(i)));
    const ideal = SIZES[idx];
    if (!p) return { size: ideal, fit: "" };
    const first = SIZES.indexOf(p.sizes[0]), last = SIZES.indexOf(p.sizes[p.sizes.length - 1]);
    if (idx > last) return { size: p.sizes[p.sizes.length - 1], fit: "tight" };
    if (idx < first) return { size: p.sizes[0], fit: "loose" };
    return { size: ideal, fit: "exact" };
  }

  /* ---------- мерки клиента: проверка, профиль фигуры, ТЗ для швеи ---------- */
  // Допустимые значения, см. Диапазоны широкие: от Petite до Plus-size и Tall.
  // Значение вне диапазона почти наверняка опечатка (например, мм вместо см), поэтому оно не применяется.
  const MEAS_RANGE = {
    height: [130, 220], bust: [60, 175], underbust: [55, 165], waist: [45, 175], hips: [65, 185],
    neck: [25, 60], shoulder: [28, 60], backLength: [30, 56], armLength: [45, 78], upperarm: [18, 62],
    wrist: [12, 26], thigh: [35, 105], knee: [25, 62], calf: [24, 62], ankle: [17, 36], inseam: [55, 100],
  };
  const MEAS_ORDER = ["height", "bust", "underbust", "waist", "hips", "neck", "shoulder", "backLength", "armLength", "upperarm", "wrist", "thigh", "knee", "calf", "ankle", "inseam"];

  // одно поле: число в диапазоне → { value } или { error }
  function checkMeas(key, raw) {
    const v = typeof raw === "number" ? raw : parseFloat(String(raw).replace(",", "."));
    if (!Number.isFinite(v) || v <= 0) return { error: "empty" };
    const r = MEAS_RANGE[key];
    if (r && v < r[0]) return { error: "low", min: r[0], max: r[1] };
    if (r && v > r[1]) return { error: "high", min: r[0], max: r[1] };
    return { value: Math.round(v * 2) / 2 };
  }

  // все мерки вместе: ошибки по полям + предупреждения о несогласованных значениях
  function validateMeas(m) {
    const errors = {}, warnings = [];
    for (const k of MEAS_ORDER) if (m[k] != null) { const c = checkMeas(k, m[k]); if (c.error) errors[k] = c; }
    const ok = (k) => m[k] > 0 && !errors[k];
    if (ok("bust") && ok("underbust") && m.underbust >= m.bust) warnings.push({ key: "underbust", code: "underbustOverBust" });
    if (ok("inseam") && ok("height")) {
      const r = m.inseam / m.height;
      if (r < 0.37 || r > 0.53) warnings.push({ key: "inseam", code: "inseamRatio" });
    }
    if (ok("waist") && ok("hips") && m.hips < m.waist * 0.8) warnings.push({ key: "hips", code: "hipsUnderWaist" });
    if (ok("calf") && ok("thigh") && m.calf >= m.thigh) warnings.push({ key: "calf", code: "calfOverThigh" });
    return { errors, warnings, valid: !Object.keys(errors).length };
  }

  // Профиль фигуры: Petite / Tall по росту, Plus-size — когда обхваты больше самого большого размера сетки.
  // outOfGrid — нужны лекала по индивидуальным меркам, а не размер из сетки.
  const PROFILE = { f: { petite: 160, tall: 176 }, m: { petite: 168, tall: 188 } };
  function figureProfile(m, gender) {
    const g = gender === "m" ? "m" : "f", top = SIZE_CHART[g].XXL, bottom = SIZE_CHART[g].XS, lim = PROFILE[g];
    const tags = [];
    if (m.height < lim.petite) tags.push("petite");
    if (m.height >= lim.tall) tags.push("tall");
    const over = ["bust", "waist", "hips"].filter((k) => m[k] > top[k]);
    const under = ["bust", "waist", "hips"].filter((k) => m[k] > 0 && m[k] < bottom[k] - 4);
    if (over.length) tags.push("plus");
    // разница между верхом и низом больше двух размеров — верх и низ кроятся разными размерами
    const sz = (k) => SIZES.findIndex((s) => SIZE_CHART[g][s][k] >= m[k]);
    const iTop = sz("bust"), iHip = sz("hips");
    const split = iTop >= 0 && iHip >= 0 && Math.abs(iTop - iHip) >= 2;
    if (split) tags.push("split");
    const lenOff = m.height < SIZE_HEIGHT[g][0] - 2 || m.height > SIZE_HEIGHT[g][1] + 2;
    return { tags, over, under, split, lengthAdjust: lenOff, outOfGrid: over.length > 0 || under.length > 0 };
  }

  /* ТЗ для швеи / сервера заказов. Без сети: просто объект, который можно сохранить или отправить.
     input: { body, meas (итоговые мерки), source ({k: "manual"|"auto"}), items: [{ p, size, tailor, inseam }] } */
  const SPEC_VERSION = 1;
  function buildOrderSpec({ body: b, meas: m, source = {}, items = [] }) {
    const g = b.gender === "m" ? "m" : "f";
    const profile = figureProfile(m, g);
    const check = validateMeas(m);
    const measurements = {};
    for (const k of MEAS_ORDER) if (m[k] > 0) measurements[k] = { value: r1(m[k]), unit: "cm", source: k === "height" ? "manual" : source[k] || "auto" };
    return {
      schema: "moon.order-spec", version: SPEC_VERSION,
      createdAt: new Date().toISOString(),
      lang: settings.lang,
      client: {
        gender: g, height: b.height, weight: b.weight, figureType: b.shape || null,
        profile: profile.tags, outOfGrid: profile.outOfGrid, lengthAdjust: profile.lengthAdjust,
        shoes: b.shoes || null,
      },
      measurements,
      warnings: check.warnings.map((w) => w.code),
      items: items.map(({ p, size, tailor }) => {
        const fit = sizeFit(p, size, m, g, { shoes: b.shoes, tailor: !!tailor });
        const chart = SIZE_CHART[p.gender || g][size];
        const pf = p.fit || {}, design = (k) => (pf.ease || {})[k === "band" ? "waist" : k] || 0;
        const it = {
          id: p.id, name: pName(p), category: p.cat, size,
          sizeIntl: { ru: chart.ru, eu: chart.eu, us: chart.us },
          // grid — шьём размер из сетки с правками; made-to-measure — лекало строится по меркам
          pattern: profile.outOfGrid || fit.tooTight ? "made-to-measure" : "grid",
          fit: fit.tight ? "tight" : fit.fit,
          // по каждой мерке: тело / изделие размера / свобода; target — каким должно быть готовое изделие (тело + задуманная свобода)
          ease: fit.rows.concat(fit.info || []).map((r) => ({ key: r.key, body: r.body, garment: r.garment, ease: r.ease, ...(r.info ? { info: true } : { target: r1(r.body + design(r.key)) }) })),
          alterations: [],
        };
        // что поменять в лекале: где свободы меньше минимальной — выпустить, где сильно больше — забрать
        for (const r of fit.rows) {
          const min = (MIN_EASE[r.key] ?? 2) - (pf.stretch || 0);
          if (r.ease < min) it.alterations.push({ type: "letOut", key: r.key, cm: r1(min - r.ease) });
          else if (r.ease > design(r.key) + 8) it.alterations.push({ type: "takeIn", key: r.key, cm: r1(r.ease - design(r.key)) });
        }
        if (fit.hem) {
          it.length = { inseam: fit.hem.inseam, standard: fit.hem.std, hem: fit.hem.status, tailored: fit.hem.tailored };
          if (fit.hem.tailored && fit.hem.inseam !== fit.hem.std) it.alterations.push({ type: "hem", key: "inseam", cm: fit.hem.inseam });
        }
        if (profile.lengthAdjust && !fit.hem) it.alterations.push({ type: "length", key: "height", cm: b.height });
        return it;
      }),
    };
  }

  // Отправка ТЗ. Пока сервера нет (API_URL пуст), ТЗ сохраняется файлом.
  // Когда появится бэкенд, достаточно задать MOON.API_URL = "https://…/orders/spec".
  async function submitSpec(spec) {
    const url = window.MOON && window.MOON.API_URL;
    if (url) {
      const res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(spec) });
      if (!res.ok) throw new Error("HTTP " + res.status);
      return { sent: true, response: await res.json().catch(() => null) };
    }
    downloadJSON(spec, `moon-spec-${spec.createdAt.slice(0, 10)}.json`);
    return { sent: false, downloaded: true };
  }
  function downloadJSON(obj, name) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([JSON.stringify(obj, null, 2)], { type: "application/json" }));
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 0);
  }

  /* ---------- корзина ---------- */
  let cart = store.get("moon-cart", []).filter((l) => byId(l.id));
  let promo = store.get("moon-promo", 0);
  function saveCart() { store.set("moon-cart", cart); store.set("moon-promo", promo); renderChrome(); }
  // extra.inseam — брюки, подшитые под рост покупателя (длина по внутреннему шву, см)
  function addToCart(id, size, qty = 1, extra = {}) {
    const p = byId(id);
    size = size || recommendFor(p).size;
    if (!p.sizes.includes(size)) size = p.sizes[Math.floor(p.sizes.length / 2)];
    const inseam = extra.inseam || null;
    const line = cart.find((l) => l.id === id && l.size === size && (l.inseam || null) === inseam);
    if (line) line.qty += qty; else cart.push(inseam ? { id, size, qty, inseam } : { id, size, qty });
    saveCart();
    const cc = document.querySelector(".cart-count");
    if (cc) { cc.classList.remove("bump"); void cc.offsetWidth; cc.classList.add("bump"); }
    toast(t("toast.added", { name: pName(p), size }), "cart.html");
  }
  function totals(deliveryKey) {
    const sub = cart.reduce((s, l) => s + byId(l.id).usd * l.qty, 0);
    const disc = Math.round(sub * promo * 100) / 100;
    let del = deliveryKey == null ? null : DELIVERY[deliveryKey] || 0;
    if (del && sub - disc >= FREE_FROM) del = 0;
    return { sub, disc, del, total: sub - disc + (del || 0), count: cart.reduce((s, l) => s + l.qty, 0) };
  }

  /* ---------- общие фрагменты разметки ---------- */
  const ICON = {
    bag: '<svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M5 8h14l-1.2 11.2a2 2 0 0 1-2 1.8H8.2a2 2 0 0 1-2-1.8L5 8Z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/></svg>',
    globe: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3Z"/></svg>',
    close: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18"/></svg>',
  };
  const NAV = [["home", "index.html"], ["about", "about.html"], ["catalog", "catalog.html"], ["fitting", "fitting.html"]];

  function cardHTML(p, i = 0) {
    return `
    <article class="card reveal" style="--d:${(i % 4) * 70}ms">
      <div class="card-img">
        <a href="product.html?id=${p.id}" class="card-link" aria-label="${pName(p)}">${productSVG(p)}</a>
        ${p.tag ? `<span class="card-tag">${t("tag." + p.tag)}</span>` : ""}
        <div class="card-quick">
          <button type="button" data-add="${p.id}">${t("card.add")}</button>
          <a href="fitting.html?try=${p.id}">${t("card.try")}</a>
        </div>
      </div>
      <a href="product.html?id=${p.id}" class="card-info">
        <div><h3>${pName(p)}</h3><p>${p.fit && p.fit.type === "pants" ? t("rise." + p.fit.rise + "S") + " · " + t("sil." + p.fit.silhouette) : t("cat." + p.cat)}</p></div>
        <span class="card-price">${money(p.usd)}</span>
      </a>
    </article>`;
  }
  document.addEventListener("click", (e) => {
    const b = e.target.closest("[data-add]");
    if (b) { e.preventDefault(); addToCart(b.dataset.add); }
  });

  function chromeHTML() {
    const page = document.body.dataset.page;
    const links = NAV.map(([k, href]) => `<a href="${href}" class="${page === k ? "active" : ""}" data-i18n="nav.${k}">${t("nav." + k)}</a>`).join("");
    return `
    <header class="header" id="header">
      <a href="index.html" class="logo" aria-label="MOON"><span class="logo-moon"></span><span class="logo-text">MOON</span></a>
      <nav class="nav" aria-label="Main">${links}</nav>
      <div class="header-actions">
        <button type="button" class="pill-btn" data-open-settings aria-label="${t("settings.title")}">${ICON.globe}<span class="set-label"></span></button>
        <a href="cart.html" class="cart-btn ${page === "cart" ? "active" : ""}" aria-label="${t("nav.cart")}">${ICON.bag}<span class="cart-count">0</span></a>
        <button type="button" class="burger" id="burger" aria-label="${t("nav.menu")}" aria-expanded="false"><span></span><span></span></button>
      </div>
    </header>
    <div class="mnav" id="mnav" aria-hidden="true">
      <nav>${NAV.map(([k, href], i) => `<a href="${href}" style="--i:${i}" class="${page === k ? "active" : ""}" data-i18n="nav.${k}">${t("nav." + k)}</a>`).join("")}
        <a href="cart.html" style="--i:4" data-i18n="nav.cart">${t("nav.cart")}</a></nav>
      <button type="button" class="btn btn-ghost" data-open-settings>${ICON.globe}<span data-i18n="settings.title">${t("settings.title")}</span> · <span class="set-label"></span></button>
    </div>
    <div class="modal" id="settings" aria-hidden="true" role="dialog" aria-labelledby="setTitle">
      <div class="modal-card settings-card">
        <button type="button" class="icon-btn modal-close" data-close-settings aria-label="${t("nav.close")}">${ICON.close}</button>
        <h2 id="setTitle" data-i18n="settings.title">${t("settings.title")}</h2>
        <div class="field">
          <span class="label" data-i18n="settings.lang">${t("settings.lang")}</span>
          <div class="seg" id="setLang">${Object.entries(LANGS).map(([k, v]) => `<button type="button" data-v="${k}">${v}</button>`).join("")}</div>
        </div>
        <div class="field">
          <span class="label" data-i18n="settings.currency">${t("settings.currency")}</span>
          <div class="cur-cards" id="setCur">
            <button type="button" data-v="UZS"><b>UZS</b><small data-i18n="settings.uzs">${t("settings.uzs")}</small></button>
            <button type="button" data-v="USD"><b>USD</b><small data-i18n="settings.usd">${t("settings.usd")}</small></button>
          </div>
          <p class="muted small" id="setNote"></p>
        </div>
        <button type="button" class="btn btn-primary full" data-close-settings data-i18n="settings.done">${t("settings.done")}</button>
      </div>
    </div>
    <div class="toast" id="toast" role="status"></div>`;
  }

  function footerHTML() {
    return `
    <footer class="footer">
      <div class="footer-grid">
        <div class="footer-brand">
          <a href="index.html" class="logo"><span class="logo-moon"></span><span class="logo-text">MOON</span></a>
          <p class="muted" data-i18n="footer.tagline">${t("footer.tagline")}</p>
        </div>
        <div><h4 data-i18n="footer.shop">${t("footer.shop")}</h4>
          ${["top", "bottom", "dress", "outer"].map((c) => `<a href="catalog.html?cat=${c}" data-i18n="cat.${c}">${t("cat." + c)}</a>`).join("")}</div>
        <div><h4 data-i18n="footer.help">${t("footer.help")}</h4>
          <a href="cart.html" data-i18n="footer.delivery">${t("footer.delivery")}</a>
          <a href="about.html" data-i18n="footer.returns">${t("footer.returns")}</a>
          <a href="fitting.html" data-i18n="footer.sizes">${t("footer.sizes")}</a></div>
        <div><h4 data-i18n="footer.contacts">${t("footer.contacts")}</h4>
          <span data-i18n="footer.city">${t("footer.city")}</span>
          <span>+998 00 000 00 00</span>
          <span>hello@moon.example</span></div>
      </div>
      <div class="footer-bottom">
        <span class="muted" data-i18n="footer.rights">${t("footer.rights")}</span>
        <button type="button" class="link-btn" data-open-settings>${ICON.globe} <span class="set-label"></span></button>
      </div>
    </footer>`;
  }

  /* ---------- применение переводов ---------- */
  function applyI18n(root = document) {
    document.documentElement.lang = settings.lang;
    root.querySelectorAll("[data-i18n]").forEach((el) => (el.textContent = t(el.dataset.i18n)));
    root.querySelectorAll("[data-i18n-html]").forEach((el) => (el.innerHTML = t(el.dataset.i18nHtml)));
    root.querySelectorAll("[data-i18n-ph]").forEach((el) => (el.placeholder = t(el.dataset.i18nPh)));
    root.querySelectorAll("[data-i18n-aria]").forEach((el) => el.setAttribute("aria-label", t(el.dataset.i18nAria)));
    const tk = document.body.dataset.title;
    if (tk) document.title = t(tk);
  }

  function renderChrome() {
    document.querySelectorAll(".set-label").forEach((el) => (el.textContent = settings.lang.toUpperCase() + " · " + settings.cur));
    const cc = document.querySelector(".cart-count");
    if (cc) { const n = totals().count; cc.textContent = n; cc.hidden = !n; }
    document.querySelectorAll("#setLang button").forEach((b) => b.classList.toggle("active", b.dataset.v === settings.lang));
    document.querySelectorAll("#setCur button").forEach((b) => b.classList.toggle("active", b.dataset.v === settings.cur));
    const note = document.getElementById("setNote");
    if (note) note.textContent = t("settings.note", { rate: group(RATE, settings.lang === "en" ? "," : " ") });
  }

  /* ---------- toast ---------- */
  let toastT;
  function toast(msg, href) {
    const el = document.getElementById("toast");
    if (!el) return;
    el.innerHTML = `<span></span>${href ? `<a href="${href}">${t("toast.view")} →</a>` : ""}`;
    el.firstChild.textContent = msg;
    el.classList.add("show");
    clearTimeout(toastT);
    toastT = setTimeout(() => el.classList.remove("show"), 2600);
  }

  /* ---------- поведение шапки, меню, настроек ---------- */
  function bindChrome() {
    const header = document.getElementById("header");
    const onScroll = () => header.classList.toggle("scrolled", window.scrollY > 10);
    onScroll();
    addEventListener("scroll", onScroll, { passive: true });

    const burger = document.getElementById("burger"), mnav = document.getElementById("mnav");
    const setMenu = (open) => {
      document.body.classList.toggle("menu-open", open);
      burger.setAttribute("aria-expanded", open);
      mnav.setAttribute("aria-hidden", !open);
    };
    burger.addEventListener("click", () => setMenu(!document.body.classList.contains("menu-open")));

    const modal = document.getElementById("settings");
    const openSet = () => { setMenu(false); modal.classList.add("show"); modal.setAttribute("aria-hidden", "false"); };
    const closeSet = () => { modal.classList.remove("show"); modal.setAttribute("aria-hidden", "true"); };
    document.querySelectorAll("[data-open-settings]").forEach((b) => b.addEventListener("click", openSet));
    document.querySelectorAll("[data-close-settings]").forEach((b) => b.addEventListener("click", closeSet));
    modal.addEventListener("click", (e) => { if (e.target === modal) closeSet(); });
    document.getElementById("setLang").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) update({ lang: b.dataset.v }); });
    document.getElementById("setCur").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) update({ cur: b.dataset.v }); });
    addEventListener("keydown", (e) => { if (e.key === "Escape") { closeSet(); setMenu(false); } });
  }

  /* ---------- плавное появление блоков ---------- */
  const io = "IntersectionObserver" in window
    ? new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add("in"); io.unobserve(e.target); } }), { rootMargin: "0px 0px -8% 0px" })
    : null;
  function observeReveal(root = document) {
    root.querySelectorAll(".reveal:not(.in)").forEach((el) => (io ? io.observe(el) : el.classList.add("in")));
  }

  /* ---------- старт ---------- */
  document.getElementById("siteHeader").outerHTML = chromeHTML();
  document.getElementById("siteFooter").outerHTML = footerHTML();
  bindChrome();
  applyI18n();
  renderChrome();

  window.MOON = {
    RATE, FREE_FROM, DELIVERY, SIZES, PRODUCTS, SIZE_CHART, SIZE_HEIGHT, PANTS, SHOES, settings, store, body, sizeFit, pantsHem, riseBelowWaist,
    t, money, byId, pName, pDesc, productSVG, cardHTML, observeReveal, toast,
    addToCart, totals, saveBody, bmi, recommendFor,
    MEAS_RANGE, MEAS_ORDER, checkMeas, validateMeas, figureProfile, buildOrderSpec, submitSpec, downloadJSON, API_URL: "",
    get cart() { return cart; },
    set cart(v) { cart = v; saveCart(); },
    get promo() { return promo; },
    set promo(v) { promo = v; saveCart(); },
    saveCart,
    param: (k) => new URLSearchParams(location.search).get(k),
    onChange: (fn) => listeners.push(fn),
    applyI18n,
  };
})();
