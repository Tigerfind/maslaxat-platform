import translations from '../../i18n/translations';
import { DOCUMENTS } from './LegalPage';

// Экран согласия и политика называют одних и тех же получателей: так требует App Store (5.1.2(i))
test('согласие и политика называют AXELION и Microsoft Azure на всех языках, Anthropic — только «если включено»', () => {
  for (const lang of ['ru', 'uz', 'en']) {
    const consent = translations.aiConsent[lang];
    expect(consent.who).toMatch(/AXELION.*Microsoft Azure/);
    expect(consent.who).toMatch(/Cloudflare/); // через его сеть идут запросы к elɘx (шлюз AXELION, Qirol и база законов за Cloudflare)
    expect(consent.who).not.toMatch(/Anthropic|AI Gate/);
    expect(consent.whoMaybe).toMatch(/Anthropic/);
    const policy = DOCUMENTS[lang].privacy.sections;
    const recipients = policy.find(([title]) => title.startsWith('4.'));
    expect(recipients[2][0]).toMatch(/AXELION.*Microsoft Azure/);
    expect(recipients[2].join(' ')).toMatch(/Cloudflare/);
    expect(policy.find(([title]) => title.startsWith('5.'))[1]).toMatch(/Microsoft Azure.*Cloudflare/);
    expect(policy.find(([title]) => title.startsWith('6.'))[1]).toMatch(/30/);
    expect(DOCUMENTS[lang].operator).toMatch(/AXELION/);
  }
});
