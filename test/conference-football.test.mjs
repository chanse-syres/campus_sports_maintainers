import test from 'node:test';
import assert from 'node:assert/strict';
import { getSchool, getSport } from '../src/config.mjs';
import { conferenceNewsSource, conferenceNewsSources, conferenceFootballSource } from '../src/adapters/conference-football.mjs';
import { maintainSchool } from '../src/maintainer.mjs';
import { newsFeedDefinitions } from '../src/adapters/web-news.mjs';
import { resolveProvider } from '../src/providers.mjs';

const targets = [
  ['central-connecticut-state-university', 'necsports.com'],
  ['tennessee-technological-university', 'soconsports.com'],
];

test('conference replacements cover only reviewed sponsored sports at the two verified members', async () => {
  assert.deepEqual(Object.keys(conferenceNewsSources).sort(), targets.map(([slug]) => slug).sort());
  assert.equal(conferenceFootballSource, conferenceNewsSource);
  for (const [slug, host] of targets) {
    const school = await getSchool(slug), reviewed = conferenceNewsSources[slug];
    assert.equal(reviewed.ncaaId, String(school.ncaaId));
    for (const [sportSlug, path] of Object.entries(reviewed.sports)) {
      const sport = getSport(school, sportSlug), source = conferenceNewsSource(school, sport);
      assert.equal(reviewed.conference, sport.conference.slug);
      assert.equal(source.url, `https://${host}/archives.aspx?path=${path}`);
      assert.deepEqual(source.allowedHosts, [host]);
    }
    for (const sport of school.sports.filter(value => !reviewed.sports[value.slug])) assert.equal(conferenceNewsSource(school, sport), null);
  }
  const other = await getSchool('oregon-state-university');
  assert.equal(conferenceNewsSource(other, getSport(other, 'football')), null);
});

test('conference replacements resolve canonical school, sport, and conference identities', async () => {
  for (const [slug, host] of targets) {
    const school = await getSchool(slug), football = getSport(school, 'football');
    assert.throws(() => conferenceNewsSource({ ...school, ncaaId: 999 }, football), /catalog/);
    assert.throws(() => conferenceNewsSource({ ...school, name: 'Another university' }, football), /catalog/);
    assert.throws(() => conferenceNewsSource(school, { ...football, code: 'MBA' }), /identity mismatch/);
    const forgedSport = { ...football, conference: { slug: 'another-conference', name: 'Another Conference' } };
    const source = conferenceNewsSource({ ...school, sports: [forgedSport] }, forgedSport);
    assert.equal(source.url, `https://${host}/archives.aspx?path=football`);
  }
});

test('Tennessee Tech uses its own baseball and women\'s basketball archives with sport and school scope intact', async () => {
  const school = await getSchool('tennessee-technological-university');
  assert.equal(conferenceNewsSource(school, getSport(school, 'basketball')).url, 'https://soconsports.com/archives.aspx?path=mbball');
  const feeds = new Map(newsFeedDefinitions().map(feed => [feed.url, feed]));
  for (const [sport, label] of [['baseball', 'Baseball'], ['womens-basketball', "Women's Basketball"]]) {
    const archive = `https://ttusports.com/sports/${sport}/archives`;
    const article = `https://ttusports.com/news/2026/12/28/${sport}-preview`;
    const story = { story_headline: 'Golden Eagles preview', story_path: article, story_postdate: '12/28/2026', sport_title: label };
    const data = [story,
      { ...story, story_headline: 'Other program', story_path: '/news/2026/12/28/mens-basketball-preview', sport_title: "Men's Basketball" },
      { ...story, story_headline: 'Other school', story_path: article.replace('ttusports.com', 'other.example') }];
    const calls = [], provider = resolveProvider(school, sport);
    const snapshot = await maintainSchool(school.slug, { sport, now: '2026-12-29T00:00:00.000Z', metadataBudget: 0, get: async url => {
      calls.push(url);
      if (url === archive) return `<script>var obj = ${JSON.stringify({ type: 'stories', data })};</script>`;
      if (url === provider?.news?.sourceUrl) return JSON.stringify({ header: provider.news.header, link: { href: provider.news.leagueIndexUrl }, articles: [] });
      const feed = feeds.get(url);
      if (feed) return `<rss version="2.0"><channel><title>${feed.feedTitle.replaceAll('&', '&amp;')}</title></channel></rss>`;
      throw new Error(`Unexpected fixture request: ${url}`);
    } });
    assert.deepEqual(calls.filter(url => ['soconsports.com', 'ttusports.com', 'www.ttusports.com'].includes(new URL(url).hostname)), [archive]);
    const { news } = snapshot.sports[sport];
    assert.equal(news.status, 'ok');
    assert.equal(news.sourceUrl, archive);
    assert.equal(news.sources[0].recordCount, 1);
    assert.deepEqual(news.records.map(record => record.url), [article]);
    assert.equal(news.records[0].discoverySourceUrl, archive);
    assert.equal(news.records[0].publisher, `${school.name} Athletics`);
  }
});
