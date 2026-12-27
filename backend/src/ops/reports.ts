/** #53 yearly report generation; structured facts only, run-language templates. */
export type YearlyReportFacts = {
  year: number;
  population: number;
  births: number;
  deaths: number;
  grainHarvest: number;
  treasuryPfennig: number;
  locale: 'en' | 'pl';
};

export type YearlyReportView = {
  id: string;
  kind: 'year';
  year: number;
  locale: 'en' | 'pl';
  title: string;
  sections: { key: string; title: string; body: string }[];
  generated: false;
};

/** Template-first yearly report; facts never depend on narrative prose. */
export function renderYearlyReport(facts: YearlyReportFacts): YearlyReportView {
  const en = facts.locale === 'en';
  return {
    id: `yearly-${facts.year}-${facts.locale}`,
    kind: 'year',
    year: facts.year,
    locale: facts.locale,
    title: en ? `TheCity Yearly Report — Year ${facts.year}` : `TheCity Raport Roczny — Rok ${facts.year}`,
    sections: [
      {
        key: 'population',
        title: en ? 'Population' : 'Ludność',
        body: en
          ? `Population ${facts.population}; births ${facts.births}; deaths ${facts.deaths}.`
          : `Ludność ${facts.population}; narodziny ${facts.births}; zgony ${facts.deaths}.`,
      },
      {
        key: 'harvest',
        title: en ? 'Harvest' : 'Zbiory',
        body: en ? `Grain harvest ${facts.grainHarvest}.` : `Zbiór zboża ${facts.grainHarvest}.`,
      },
      {
        key: 'treasury',
        title: en ? 'Treasury' : 'Skarb',
        body: en ? `Treasury ${facts.treasuryPfennig} pfennig.` : `Skarb ${facts.treasuryPfennig} fenigów.`,
      },
    ],
    generated: false,
  };
}
