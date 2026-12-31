import { TestBed } from '@angular/core/testing';
import { ExperienceDocumentImportService } from './experience-document-import.service';

// Exercise document bytes/text at the parser boundary without a file-picker UI.
const parser = () => new ExperienceDocumentImportService() as unknown as {
  decodePdfLiteral(value: string): string;
  decodeXmlEntities(value: string): string;
  parsePdfToUnicodeMap(value: string): { glyphByCode: Map<string, string> };
  extractPdfTextFragments(value: string, fonts: ReadonlyMap<string, never>): string[];
  isSkippableParagraph(value: string[]): boolean;
};

describe('Experience document security boundaries', () => {
  it('reads text operators without treating text delimiters inside literals as PDF syntax', () => {
    expect(parser().extractPdfTextFragments(String.raw`BT /F1 12 Tf (A\(B\) C) Tj [(left[) 120 (right])] TJ (literal ET marker) Tj ET`, new Map<string, never>()))
      .toEqual(['A(B) C', 'left[right]', 'literal ET marker']);
  });

  it('finishes an unterminated PDF array without repeatedly rescanning its prefix', () => {
    expect(parser().extractPdfTextFragments('BT [' + '['.repeat(100_000), new Map<string, never>())).toEqual([]);
  });
  it('decodes PDF escapes once, retaining escaped backslashes and octal results', () => {
    expect(parser().decodePdfLiteral(String.raw`a\nb`)).toBe('a\nb');
    expect(parser().decodePdfLiteral(String.raw`a\\nb`)).toBe('a\\nb');
    expect(parser().decodePdfLiteral(String.raw`a\\\\nb`)).toBe(String.raw`a\\nb`);
    expect(parser().decodePdfLiteral(String.raw`\134n`)).toBe(String.raw`\n`);
    expect(parser().decodePdfLiteral(String.raw`\101\102\050\051\\`)).toBe('AB()\\');
    expect(parser().decodePdfLiteral('a\\\r\nb')).toBe('ab');
  });

  it('decodes XML entities once without turning encoded entity text into markup', () => {
    expect(parser().decodeXmlEntities('&amp;lt;tag&amp;gt; &amp;#39;')).toBe('&lt;tag&gt; &#39;');
    expect(parser().decodeXmlEntities('&lt;tag&gt; &quot;x&quot; &#39;y&#39; &nbsp; &amp;')).toBe('<tag> "x" \'y\'   &');
  });

  it('reads consecutive and array-based Unicode mappings', () => {
    const map = parser().parsePdfToUnicodeMap('1 beginbfchar <01><0041> endbfchar 2 beginbfrange <02><03><0042> <04><05>[<0044> <0045>] endbfrange');
    expect([...map.glyphByCode.entries()]).toEqual([['01', 'A'], ['02', 'B'], ['03', 'C'], ['04', 'D'], ['05', 'E']]);
  });

  it('rejects malformed Unicode arrays without exponential backtracking', () => {
    const value = `1 beginbfrange <00><01>[${'<00> '.repeat(20_000)}endbfrange`;
    const started = performance.now();
    parser().parsePdfToUnicodeMap(value);
    expect(performance.now() - started).toBeLessThan(1_000);
    expect(parser().parsePdfToUnicodeMap('1 beginbfrange <00><01>[<0041> garbage <0042>] endbfrange').glyphByCode.size).toBe(0);
  });

  it.each(['github.com/member', 'https://github.com/member', 'https://www.github.com/member'])('recognizes the actual GitHub contact host: %s', value => {
    expect(parser().isSkippableParagraph([value])).toBe(true);
  });

  it.each(['https://github.com.evil.test/project', 'https://evil.test/?ref=github.com', 'https://evil.test/github.com/project'])('retains project text mentioning an unrelated host: %s', value => {
    expect(parser().isSkippableParagraph([value])).toBe(false);
  });
});

describe('Experience file import', () => {
  let importer: ExperienceDocumentImportService;
  beforeEach(() => { importer = TestBed.inject(ExperienceDocumentImportService); });
  const encode = (text: string) => new TextEncoder().encode(text);
  function upload(name: string, value: string | Uint8Array) {
    const bytes = typeof value === 'string' ? encode(value) : value;
    return Object.assign(new File([], name), { arrayBuffer: async () => Uint8Array.from(bytes).buffer });
  }
  const parse = (text: string) => importer.parseFile(upload('resume.txt', text));

  it('reports progress, normalizes work history and ignores repeated jobs', async () => {
    const history = 'March 2018 - Sep 2021\nAcme\nLondon\n(Remote)\nEngineer\nTeam Lead\nTypeScript, Angular, SQL\nDelivered tools.';
    const progress = vi.fn();
    const result = await importer.parseFile(upload('Resume.V2.TXT ', 'Work Experience\n' + history + '\n\n' + history), progress);
    expect(progress.mock.calls.map(([state]) => state.percent)).toEqual([8, 34, 72, 100]);
    expect(result.entries).toEqual([{ type: 'Workspace', title: 'Engineer / Team Lead', org: 'Acme',
      dateFrom: '2018-03', dateTo: '2021-09', city: 'London (Remote)', description: 'TypeScript, Angular, SQL Delivered tools.' }]);
    expect(result.warnings).toEqual([]);
  });

  it('handles non-document files, empty files, contact details and incomplete timelines', async () => {
    await expect(importer.parseFile(upload('no-extension', 'x'))).rejects.toThrow('Upload supports');
    const onProgress = vi.fn();
    const blank = await importer.parseFile(upload('doc.txt', ' \t\u0000 '), onProgress);
    expect(blank.entries).toEqual([]);
    expect(blank.warnings[0]).toContain('readable');
    expect(onProgress.mock.lastCall?.[0].label).toContain('No experience');
    const text = ['A', 'a@b.test', 'LinkedIn', 'Phone', 'Email', 'References', 'Skills', 'Languages', 'Summary',
      'About me', 'Work experience', 'Not a date', '2020 - 2021'].join('\n\n');
    const result = await parse(text);
    expect(result.entries).toEqual([]);
    expect(result.warnings[0]).toContain('No structured');
  });

  it('preserves section types, wrapped headings, standalone dates, and a return to work history', async () => {
    const result = await parse([
      'Education\nBachelor of\nScience 2020\nTechnical University\nParis',
      'Projects\nNavigation\nIndependent project 2021 - 2022\nBuilt an application.',
      'Thesis\nRobotics\nLondon',
      'Courses\nDatabases\nSQL',
      '2023/02 to now\nNorth Inc.\nDeveloper\nKotlin\nBerlin\n(Hybrid)\nPage 2\nReleased two versions.'
    ].join('\n\n'));
    expect(result.entries).toEqual(expect.arrayContaining([
      expect.objectContaining({ type: 'School', title: 'Bachelor of Science 2020', city: 'Paris', dateFrom: '2020-01', dateTo: '2020-01' }),
      expect.objectContaining({ type: 'Additional Project', dateFrom: '2021-01', dateTo: '2022-01' }),
      expect.objectContaining({ type: 'Additional Project', title: 'Robotics', org: 'Independent Project' }),
      expect.objectContaining({ type: 'Online Session', title: 'Databases', org: 'Online Program', dateTo: 'Present' }),
      expect.objectContaining({ type: 'Workspace', dateFrom: '2023-02', dateTo: 'Present', city: 'Berlin (Hybrid)',
        title: 'Developer', description: 'Kotlin Released two versions.' })
    ]));
  });

  it.each([
    ['02/2020 - 11/2021', 'University', 'School', '2020-02', '2021-11'],
    ['13/2020 - current', 'Coursera', 'Online Session', '2020-01', 'Present'],
    ['2021/13 - 2023/3', 'Open Source Foundation', 'Additional Project', '2021-01', '2023-03'],
    ['2021 – 2022', 'Company', 'Workspace', '2021-01', '2022-01']
  ])('recognizes %s and derives a type from %s', async (date, org, type, from, to) => {
    const result = await parse(date + '\n' + org + '\nPlatform 1\nReact\nLondon');
    expect(result.entries[0]).toMatchObject({ dateFrom: from, dateTo: to, type, title: 'Platform 1' });
  });

  it('recognizes simple RTF and legacy DOC text and warns for legacy files', async () => {
    const doc = await importer.parseFile(upload('resume.doc', '2020 - Present\nAc\u0000me\nJava'));
    expect(doc.entries[0]).toMatchObject({ title: 'Acme', org: 'Acme', description: 'Java' });
    expect(doc.warnings[0]).toContain('Legacy DOC');
    const rtf = await importer.parseFile(upload('resume.rtf', String.raw`{\rtf1 2020 - 2024\par Acme\par Lead\par PHP}`));
    expect(rtf.entries[0]).toMatchObject({ title: 'Lead', org: 'Acme', description: 'PHP' });
  });

  async function compress(text: string, format: 'deflate' | 'deflate-raw') {
    const bytes = encode(text);
    const stream = new ReadableStream<BufferSource>({ start(controller) {
      controller.enqueue(bytes);
      controller.close();
    } });
    return new Uint8Array(await new Response(stream.pipeThrough(new CompressionStream(format))).arrayBuffer());
  }

  // The parser reads the local header, central directory entry and end record.
  function archive(name: string, payload: Uint8Array, method = 0) {
    const key = encode(name);
    const directory = 30 + key.length + payload.length;
    const end = directory + 46 + key.length;
    const bytes = new Uint8Array(end + 22);
    const view = new DataView(bytes.buffer);
    view.setUint32(0, 0x04034b50, true);
    view.setUint16(8, method, true);
    view.setUint16(26, key.length, true);
    bytes.set(key, 30);
    bytes.set(payload, 30 + key.length);
    view.setUint32(directory, 0x02014b50, true);
    view.setUint16(directory + 10, method, true);
    view.setUint32(directory + 20, payload.length, true);
    view.setUint16(directory + 28, key.length, true);
    bytes.set(key, directory + 46);
    view.setUint32(end, 0x06054b50, true);
    view.setUint16(end + 10, 1, true);
    view.setUint32(end + 16, directory, true);
    return { bytes, directory };
  }

  it('reads stored Word and compressed OpenDocument text through their respective XML entries', async () => {
    const xml = '<w:p>2018 - 2020</w:p><w:p>A &amp; B</w:p><w:p>Engineer</w:p>';
    const word = archive('word/document.xml', encode(xml));
    expect((await importer.parseFile(upload('resume.docx', word.bytes))).entries[0]).toMatchObject({ org: 'A & B', title: 'Engineer' });
    const data = await compress(xml.replaceAll('w:p', 'text:p'), 'deflate-raw');
    const odt = archive('content.xml', data, 8);
    expect((await importer.parseFile(upload('resume.odt', odt.bytes))).entries[0]).toMatchObject({ org: 'A & B', title: 'Engineer' });
    vi.stubGlobal('DecompressionStream', undefined);
    try {
      await expect(importer.parseFile(upload('resume.odt', odt.bytes))).rejects.toThrow('unavailable');
    } finally { vi.unstubAllGlobals(); }
  });

  it('reports missing, invalid and unsupported archive entries', async () => {
    const read = (bytes: Uint8Array) => importer.parseFile(upload('resume.odt', bytes));
    const { bytes, directory } = archive('content.xml', encode('text'), 12);
    await expect(read(bytes)).rejects.toThrow('Unsupported compressed');
    bytes[0] = 0;
    await expect(read(bytes)).rejects.toThrow('Unable to read');
    bytes[directory] = 0;
    await expect(read(bytes)).rejects.toThrow('does not contain');
    await expect(read(archive('info', encode('other')).bytes)).rejects.toThrow('does not contain');
    await expect(read(encode('not a zip'))).rejects.toThrow('Unable to read');
  });


  const readPdf = (raw: string) => importer.parseFile(upload('resume.pdf', Uint8Array.from(raw, c => c.charCodeAt(0))));
  const job = 'BT (2018 - 2021) Tj (Acme) Tj (Developer) Tj ET';
  function pdf(objects: string[], newline = '\n') {
    let source = '%PDF-1.6' + newline;
    const offsets = ['0000000000 65535 f '];
    objects.forEach((value, index) => {
      offsets.push(String(source.length).padStart(10, '0') + ' 00000 n ');
      source += [index + 1 + ' 0 obj', value, 'endobj', ''].join(newline);
    });
    return source + ['xref', '0 ' + offsets.length, ...offsets, 'trailer', '<< >>', 'startxref', source.length, '%%EOF'].join(newline);
  }

  it('resolves font references, mixed-width glyphs and indirect lengths in indexed PDF streams', async () => {
    const content = 'BT (2018 - 2021) Tj /F1 14 Tf <0102036D04> Tj [(Dev) -8 (eloper)] TJ ET';
    const raw = pdf([
      '<< /Length 4 0 R >>\r\nstream\r\n' + content + '\r\nendstream',
      '<< /ToUnicode 3 0 R >>',
      '<< /Length 9999 >>\nstream\nbeginbfchar <01><0041> <0203><0063> <04><0065> endbfchar\nendstream',
      String(content.length),
      '<< /F1 2 0 R /F1 9 0 R /F2 7 0 R /F3 6 0 R /F4 20 0 R >>',
      '<< /ToUnicode 7 0 R >>',
      '<< /ToUnicode 20 0 R >>\nstream\rnonsense\nendstream',
      '<< /Length 9 0 R >>\nstream\ntruncated',
      '<< /Length 20 >>\nstream'
    ], '\r\n');
    const result = await readPdf(raw);
    expect(result.entries).toEqual([expect.objectContaining({ org: 'Acme', title: 'Developer' })]);
  });

  it.each(['deflate', 'deflate-raw'] as const)('reads %s streams and skips unreadable streams', async format => {
    const data = String.fromCharCode(...await compress(job, format));
    const valid = '<< /Filter /FlateDecode /Length ' + data.length + ' >>\nstream\n' + data + '\nendstream';
    const invalid = '<< /Filter /FlateDecode >>\nstream\njunk\r\nendstream';
    for (const raw of [pdf([invalid, valid]), '1 0 obj\n' + invalid + '\nendobj\n1 0 obj\n' + valid]) {
      expect((await readPdf(raw)).entries[0]).toMatchObject({ title: 'Developer', org: 'Acme' });
    }
  });

  it('recovers complete fallback streams with no usable cross-reference table', async () => {
    const body = '1 0 obj\n<< /Length ' + job.length + ' >>\nstream\n' + job;
    for (const section of ['broken', '0 1\nbogus', '0 1\n0000000001 00000 n \ntrailer',
      '0 2\n0000000000 00000 n \n9999999999 00000 n \ntrailer', '1 99999999999999999', '1 9']) {
      const raw = body + '\nendstream\nendobj\n';
      const result = await readPdf(raw + 'xref\n' + section + '\nstartxref\n' + raw.length + '\n%%EOF');
      expect(result.entries[0].title).toBe('Developer');
    }
    expect((await readPdf(body)).entries[0].org).toBe('Acme');
    expect((await readPdf(body + '\nstartxref\n0\n%%EOF')).entries[0].org).toBe('Acme');
    expect((await readPdf('1 0 obj\n<< >>\nstream\nmissing end')).warnings[0]).toContain('readable');
  });

  it('handles incomplete text, comments and invalid hexadecimal operands', () => {
    const fragments = (source: string) => parser().extractPdfTextFragments(source, new Map<string, never>());
    expect(fragments('q % start\nBT Tf Tj 1 2 3 4 Td [] TJ <> Tj <GGGG> Tj <xx> Tj <0041F0B7> Tj <41> Tj (Line (1)) Tj ET % done'))
      .toEqual(['A•', 'A', 'Line (1)']);
    expect(fragments('BT <0020> Tj << >> /A 2 Tf <unfinished')).toEqual([]);
    const map = parser().parsePdfToUnicodeMap('beginbfrange <04><03><0041> <00><FFFFFF><0041> <01><02><FFFFFFFFFFFFFFFF> ' +
      '<00><FFFFFFFFFFFFFFFF><41> endbfrange beginbfchar <01><0041>');
    expect(map.glyphByCode.size).toBe(0);
  });

  it('recognizes split headers, skips page breaks, and keeps duplicate qualifications out of the preview', async () => {
    const result = await parse(['http://github.com/me', 'ftp://github.com', 'https://[', 'Academic\nbackground',
      'Education\nDesign\nSQL', 'Education\nDesign\nSQL', 'Studies\nMathematics', 'Page 1\nPage 2',
      'Projects\nThesis\nUsability\nA report.', 'Projects\nSummary\nLondon',
      'Courses\nDatabases\nSQL\nPage 2', '00/2018 - 09/2020\nAcme\nLeeds',
      '2011/0 - 2012/1\nCompany\nEngineer\n' + 'a,b,c'.repeat(40)].join('\n\n'));
    expect(result.entries.filter(row => row.title === 'Design')).toHaveLength(1);
    expect(result.entries).toContainEqual(expect.objectContaining({ org: 'Academic Program', type: 'School' }));
    expect(result.entries).toContainEqual(expect.objectContaining({ title: 'Usability A report.' }));
    expect(result.entries).toContainEqual(expect.objectContaining({ city: 'Leeds', dateFrom: '2018-01' }));
  });


  it('keeps jobs with common dates and roles, dropping only duplicate entries', async () => {
    const stream = (content: string) => '<< /Length ' + content.length + ' >>\nstream\n' + content + '\nendstream';
    const result = await readPdf(pdf([stream(job), stream(job.replace('Acme', 'North')), stream(job)]));
    expect(result.entries.map(row => [row.org, row.title, row.dateFrom])).toEqual([
      ['Acme', 'Developer', '2018-01'], ['North', 'Developer', '2018-01']
    ]);
  });

  it('handles incomplete index lines, missing stream line breaks and trailing page numbers', async () => {
    expect((await readPdf('startxref\n19\n%%EOF\nxref\n0 2\n0000000000 65535 f ')).entries).toEqual([]);
    expect((await readPdf(pdf(['<< /Length 999 >>\nstream' + job + '\nendstream']))).entries[0].org).toBe('Acme');
    expect((await parse('Education\nPage 1\nPage 2')).entries).toEqual([]);
  });

  it('reads legacy files on platforms with UTF-8 only', async () => {
    const Decoder = TextDecoder;
    vi.stubGlobal('TextDecoder', class extends Decoder {
      constructor(encoding?: string) {
        if (encoding === 'windows-1252') throw new RangeError();
        super(encoding);
      }
    });
    try {
      const result = await importer.parseFile(upload('resume.doc', '2020 - Present\nAcme\nDeveloper'));
      expect(result.entries[0].title).toBe('Developer');
    } finally { vi.unstubAllGlobals(); }
  });
});
