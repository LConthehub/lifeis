/** A tiny made-up book for the tests: "Weeknight Suppers", with two recipes and a chapter that has none. No real text. */
const page = (body: string) => `<?xml version="1.0" encoding="UTF-8"?>\n<!DOCTYPE html>\n<html xmlns="http://www.w3.org/1999/xhtml"><head><title>x</title><style>p { color: red }</style></head><body>${body}</body></html>`;

export function weeknightFiles(extra: Record<string, string> = {}): Record<string, string> {
  return {
    'mimetype': 'application/epub+zip',
    'META-INF/container.xml': '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>',
    'OEBPS/content.opf': `<?xml version="1.0"?><package xmlns="http://www.idpf.org/2007/opf" version="3.0"><metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Weeknight Suppers</dc:title></metadata>
      <manifest><item id="a" href="about.xhtml" media-type="application/xhtml+xml"/><item id="b" href="text/bean.xhtml" media-type="application/xhtml+xml"/><item id="c" href="text/chicken.xhtml" media-type="application/xhtml+xml"/><item id="pic" href="cover.png" media-type="image/png"/></manifest>
      <spine><itemref idref="a"/><itemref idref="b"/><itemref idref="c"/></spine></package>`,
    'OEBPS/about.xhtml': page('<h1>About this book</h1><p>Charlie and Loretta wrote these suppers for Hank and George the dog&#8217;s family. Cook what you like.</p><p>Every dish is plain and quick.</p>'),
    'OEBPS/text/bean.xhtml': page('<h2>Bean rice</h2><p>Serves 4</p><p>Prep: 10 minutes | Cook time: 25 minutes</p><h3>Ingredients</h3><ul><li>1 cup rice</li><li>1 can (15 oz) black beans</li><li>2 cups water</li><li>1 tsp salt</li></ul><h3>Directions</h3><ol><li>Rinse the rice.</li><li>Put the rice, beans, water and salt in a pot.</li><li>Cook until the water is gone, about 20 minutes.</li></ol><h3>Notes</h3><p>Good the next day.</p>'),
    'OEBPS/text/chicken.xhtml': page('<h2>Chicken and rice</h2><p>A one pot supper.</p><p>Serves 6</p><ul><li>4 chicken thighs</li><li>1 1/2 cups rice</li><li>3 cups broth</li></ul><ol><li>Brown the chicken in a wide pot.</li><li>Add the rice and broth.</li><li>Cover and cook for 30 minutes.</li></ol>'),
    'OEBPS/cover.png': 'not a real picture',
    ...extra,
  };
}

/** A BookFiles over a plain map of names to text. */
export function filesOf(map: Record<string, string>, encrypted = false) {
  return { names: Object.keys(map), encrypted, text: (name: string) => (name in map ? map[name]! : null) };
}
