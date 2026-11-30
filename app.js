'use strict';

/* =====================================================================
   세법 상수: 2025년 귀속 근로소득 기준 (교육용 단순화 모델)
   출처: 국세청 「Individual Income Tax and Benefit Guide for Foreigners 2026」
   (p.xxx = 안내서 쪽수). 세법이 바뀌면 이 블록만 수정하면 됩니다.
   ===================================================================== */
const LAW = {
  year: 2025,
  // [과세표준 구간 상한, 세율, 누진공제액] (p.245)
  brackets: [
    [14e6, 0.06, 0],
    [50e6, 0.15, 1.26e6],
    [88e6, 0.24, 5.76e6],
    [150e6, 0.35, 15.44e6],
    [300e6, 0.38, 19.94e6],
    [500e6, 0.40, 25.94e6],
    [1e9, 0.42, 35.94e6],
    [Infinity, 0.45, 65.94e6],
  ],
  basicPerPerson: 1_500_000,      // 기본공제 1인당 (p.235)
  elderlyExtra: 1_000_000,        // 경로우대 70세 이상 (p.237)
  disabledExtra: 2_000_000,       // 장애인 (p.237)
  womanExtra: 500_000,            // 부녀자, 근로소득금액 3천만원 이하 (p.237)
  singleParentExtra: 1_000_000,   // 한부모, 부녀자와 중복 시 한부모만 (p.237)
  // 4대보험 근로자 부담분: 안내서에 없는 2025년 고시 요율
  pensionRate: 0.045,             // 국민연금 9%의 절반
  pensionMaxMonthly: [6_170_000, 6_370_000], // 기준소득월액 상한 (1~6월, 7~12월)
  pensionMinMonthly: 400_000,
  healthRate: 0.03545,            // 건강보험 7.09%의 절반
  ltcRatio: 0.1295,               // 장기요양보험 = 건강보험료 × 12.95%
  employmentRate: 0.009,          // 고용보험
  localTaxRate: 0.1,              // 지방소득세 = 소득세 × 10%
  standardCredit: 130_000,        // 표준세액공제 (p.263)
  marriageCredit: 500_000,        // 혼인세액공제, 2024~2026년 혼인신고 (p.27, p.265)
  foreignFlatRate: 0.19,          // 외국인 근로자 단일세율 (p.147)
};

/* ---------- 세부 계산 규칙 ---------- */
// 근로소득공제 (p.229)
function earnedIncomeDeduction(g) {
  let d;
  if (g <= 5e6) d = g * 0.7;
  else if (g <= 15e6) d = 3.5e6 + (g - 5e6) * 0.4;
  else if (g <= 45e6) d = 7.5e6 + (g - 15e6) * 0.15;
  else if (g <= 1e8) d = 12e6 + (g - 45e6) * 0.05;
  else d = 14.75e6 + (g - 1e8) * 0.02;
  return Math.floor(Math.min(d, 20e6));
}

// 누진세율 (p.245)
function progressiveTax(base) {
  let tax = 0, prev = 0, topIdx = 0;
  const parts = LAW.brackets.map(([top, rate], i) => {
    const amt = Math.max(0, Math.min(base, top) - prev);
    if (amt > 0) topIdx = i;
    prev = top;
    tax += amt * rate;
    return { amt, tax: amt * rate };
  });
  return { tax: Math.floor(tax), parts, topIdx };
}

// 근로소득세액공제 한도 (p.255)
function earnedCreditLimit(g) {
  if (g <= 33e6) return 740_000;
  if (g <= 70e6) return Math.max(740_000 - (g - 33e6) * 0.008, 660_000);
  if (g <= 120e6) return Math.max(660_000 - (g - 70e6) / 2, 500_000);
  return Math.max(500_000 - (g - 120e6) / 2, 200_000);
}

// 신용카드 등 소득공제 (p.241~243)
function cardDeduction(g, h) {
  const W = 10_000, low = g <= 70e6;
  // 총급여 7천만원 초과자의 도서·공연 등은 결제수단(신용카드)으로 취급
  const credit = h.credit * W + (low ? 0 : h.culture * W);
  const thirty = h.debit * W + (low ? h.culture * W : 0);   // 체크·현금 + 문화(7천 이하)
  const forty = (h.market + h.transit) * W;                  // 전통시장 + 대중교통
  let rest = g * 0.25;                                       // 최저사용금액 (⑥)
  const after = (amt) => { const used = Math.min(rest, amt); rest -= used; return amt - used; };
  const creditOver = after(credit);
  const thirtyOver = after(thirty);
  const fortyOver = after(forty);
  const total = creditOver * 0.15 + thirtyOver * 0.30 + fortyOver * 0.40;
  const basicLimit = low ? 3e6 : 2.5e6;
  const basic = Math.min(total, basicLimit);
  // 추가공제 (⑦): 전통시장·대중교통·도서·공연 공제분으로 기본한도 초과분을 추가 한도까지 인정
  const cultureOver = low ? Math.max(0, thirtyOver - h.debit * W) : 0;
  const specialPart = fortyOver * 0.40 + cultureOver * 0.30;
  const extra = Math.min(total - basic, specialPart, low ? 3e6 : 2e6);
  return Math.floor(basic + extra);
}

function childCredit(n) {
  if (n <= 0) return 0;
  if (n === 1) return 250_000;
  return 550_000 + (n - 2) * 400_000;
}

const NEWBORN_CREDIT = [0, 300_000, 500_000, 700_000]; // (p.257)

/* ---------- 한 가구(근로자 1인)의 전체 계산 ---------- */
function calc(h) {
  const W = 10_000; // 입력 단위: 만원
  const gross = h.salary * W;
  const nontax = h.nontax * W;
  const kids = h.kids, kids8 = Math.min(h.kids8, kids);
  const parents = h.parents, elderly = Math.min(h.elderly, parents);

  // ① 근로소득금액
  const eid = earnedIncomeDeduction(gross);
  const earned = gross - eid;

  // ② 소득공제 → 과세표준
  const persons = 1 + (h.spouse ? 1 : 0) + kids + parents;
  const basic = persons * LAW.basicPerPerson;
  const woman = h.woman && !h.singleParent && earned <= 30e6;
  const extra = elderly * LAW.elderlyExtra + h.disabled * LAW.disabledExtra +
    (h.singleParent ? LAW.singleParentExtra : 0) + (woman ? LAW.womanExtra : 0);
  const monthly = gross / 12;
  const pension = gross > 0 ? LAW.pensionMaxMonthly.reduce((s, cap) =>
    s + Math.floor(Math.min(Math.max(monthly, LAW.pensionMinMonthly), cap) * LAW.pensionRate) * 6, 0) : 0;
  const health = Math.floor(monthly * LAW.healthRate) * 12;
  const ltc = Math.floor(health * LAW.ltcRatio);
  const employment = Math.floor(gross * LAW.employmentRate);
  const social = health + ltc + employment;
  const card = cardDeduction(gross, h);
  const housing = gross <= 70e6 ? Math.floor(Math.min(h.housingSavings * W, 3e6) * 0.4) : 0; // (p.29)
  const taxBase = Math.max(0, earned - basic - extra - pension - social - card - housing);

  // ③ 산출세액 → 세액공제 → 결정세액
  const { tax: calcTax, parts, topIdx } = progressiveTax(taxBase);
  const earnedCreditRaw = calcTax <= 1.3e6 ? calcTax * 0.55 : 715_000 + (calcTax - 1.3e6) * 0.30;
  const earnedCredit = Math.floor(Math.min(earnedCreditRaw, earnedCreditLimit(gross)));
  const kidCredit = childCredit(kids8);
  const newbornCredit = NEWBORN_CREDIT[h.newborn] || 0;
  const marriage = h.marriage ? LAW.marriageCredit : 0;
  const pensionAcct = Math.floor(Math.min(h.pensionAccount * W, 9e6) * (gross <= 55e6 ? 0.15 : 0.12)); // (p.257)

  // 특별세액공제 (p.259~261)
  const threshold = gross * 0.03;
  const otherMed = h.medicalOther * W, selfMed = h.medicalSelf * W;
  const otherEligible = Math.min(Math.max(0, otherMed - threshold), 7e6);
  const selfEligible = Math.max(0, selfMed - Math.max(0, threshold - otherMed));
  const eduEligible = h.eduSelf * W + Math.min(h.eduKids * W, kids * 3e6);
  const insuranceCredit = Math.min(h.insurance * W, 1e6) * 0.12;
  const medicalCredit = (otherEligible + selfEligible) * 0.15;
  const eduCredit = eduEligible * 0.15;
  const donationCredit = Math.min(h.donation * W, 1e7) * 0.15 + Math.max(0, h.donation * W - 1e7) * 0.30;
  const itemized = Math.floor(insuranceCredit + medicalCredit + eduCredit + donationCredit);
  const useStandard = itemized < LAW.standardCredit;
  const specialCredit = useStandard ? LAW.standardCredit : itemized;

  const totalCredit = earnedCredit + kidCredit + newbornCredit + marriage + pensionAcct + specialCredit;
  const incomeTax = Math.max(0, calcTax - totalCredit);
  const localTax = Math.floor(incomeTax * LAW.localTaxRate);
  const totalTax = incomeTax + localTax;

  // ④ 지표
  const takeHome = gross + nontax - pension - social - totalTax;
  // 외국인 단일세율: 비과세 포함 총급여 × 19%, 공제 없음 (p.147)
  const flatTax = Math.floor((gross + nontax) * LAW.foreignFlatRate);
  const flatTotal = flatTax + Math.floor(flatTax * LAW.localTaxRate);
  return {
    gross, nontax, eid, earned, persons, basic, extra, woman, pension, health, ltc, employment,
    social, card, housing, taxBase, calcTax, parts, topIdx, marginalRate: LAW.brackets[topIdx][1],
    earnedCredit, kidCredit, newbornCredit, marriage, pensionAcct,
    insuranceCredit, medicalCredit, eduCredit, donationCredit, itemized, useStandard, specialCredit,
    totalCredit, incomeTax, localTax, totalTax, takeHome, flatTotal,
    effectiveRate: gross > 0 ? totalTax / gross : 0,
  };
}

/* =====================================================================
   언어 / Language: 한국어(ko)와 영어(en). [ko, en] 쌍에서 현재 언어를 고름.
   ===================================================================== */
let LANG = 'ko';
const L = (pair) => (Array.isArray(pair) ? pair[LANG === 'en' ? 1 : 0] : pair);

/* =====================================================================
   가상의 세 가구 시나리오 (금액 단위: 만원)
   ===================================================================== */
const PRESETS = [
  {
    name: { ko: '가구 A · 1인 가구 사회초년생', en: 'Household A · Single first-jobber' },
    story: {
      ko: '27세 회사원 지우. 혼자 살며 부양가족이 없고, 무주택자로 청약저축에 가입했습니다.',
      en: 'Jiwoo, 27, office worker. Lives alone with no dependents, owns no home and pays into a housing subscription savings account.',
    },
    salary: 3200, nontax: 240, spouse: false, kids: 0, kids8: 0, newborn: 0,
    parents: 0, elderly: 0, disabled: 0, woman: false, singleParent: false, marriage: false,
    credit: 1200, debit: 300, culture: 30, market: 0, transit: 80, housingSavings: 120,
    pensionAccount: 0, insurance: 60, medicalSelf: 50, medicalOther: 0, eduSelf: 0, eduKids: 0, donation: 10,
  },
  {
    name: { ko: '가구 B · 맞벌이 4인 가구', en: 'Household B · Dual-earner family of four' },
    story: {
      ko: '42세 민수 (배우자도 근로소득이 있음). 자녀 2명: 10살, 5살. 연금저축에 연 400만원을 넣습니다.',
      en: 'Minsu, 42 (the spouse also has wage income). Two children aged 10 and 5. Puts 4 million won a year into a pension savings account.',
    },
    salary: 6500, nontax: 240, spouse: false, kids: 2, kids8: 1, newborn: 0,
    parents: 0, elderly: 0, disabled: 0, woman: false, singleParent: false, marriage: false,
    credit: 1800, debit: 600, culture: 40, market: 50, transit: 60, housingSavings: 0,
    pensionAccount: 400, insurance: 120, medicalSelf: 50, medicalOther: 200, eduSelf: 0, eduKids: 300, donation: 30,
  },
  {
    name: { ko: '가구 C · 외벌이 다자녀·부모 부양', en: 'Household C · Single earner, three children and a parent' },
    story: {
      ko: '48세 서연 혼자 벌어 배우자, 자녀 3명 (14살, 11살, 올해 출생), 75세 어머니를 부양합니다.',
      en: 'Seoyeon, 48, is the only earner and supports a spouse, three children (14, 11 and a newborn) and her 75-year-old mother.',
    },
    salary: 12000, nontax: 240, spouse: true, kids: 3, kids8: 2, newborn: 3,
    parents: 1, elderly: 1, disabled: 0, woman: false, singleParent: false, marriage: false,
    credit: 3500, debit: 500, culture: 0, market: 100, transit: 0, housingSavings: 0,
    pensionAccount: 900, insurance: 200, medicalSelf: 400, medicalOther: 200, eduSelf: 0, eduKids: 500, donation: 100,
  },
];

/* ---------- PBL 프로젝트 메뉴: 열 가지 비교 세트 (교재 11.9절) ----------
   공통 기준: 비과세 식대 240, 신용카드 사용액 = 연봉의 30%, 보험료 100 (만원).
   한 세트 안에서는 한 가지만 다르게 하여 그 제도의 효과를 드러낸다. */
const BLANK = {
  nontax: 240, spouse: false, kids: 0, kids8: 0, newborn: 0, parents: 0, elderly: 0, disabled: 0,
  woman: false, singleParent: false, marriage: false, credit: 0, debit: 0, culture: 0, market: 0, transit: 0,
  housingSavings: 0, pensionAccount: 0, insurance: 100, medicalSelf: 0, medicalOther: 0, eduSelf: 0, eduKids: 0, donation: 0,
};
// hh(이름 [ko,en], 설명 [ko,en], 연봉, 그 밖의 입력값)
const hh = (letter, name, story, salary, more = {}) => ({
  ...BLANK, credit: Math.round(salary * 0.3), salary, ...more,
  name: { ko: `가구 ${letter} · ${name[0]}`, en: `Household ${letter} · ${name[1]}` },
  story: { ko: story[0], en: story[1] },
});
const FAM4 = { spouse: true, kids: 2, kids8: 1 };

const SETS = [
  {
    title: ['교재 예시: 세 가구', 'Chapter example: three households'],
    question: ['교재 11.9절의 기본 시나리오입니다.', 'The baseline scenario from Section 11.9 of the textbook.'],
    households: PRESETS,
  },
  {
    title: ['1. 같은 연봉, 다른 가족', '1. Same pay, different family'],
    question: ['연봉이 같으면 세금도 같아야 할까? · 수평적 공평성, 인적공제', 'Should equal pay mean equal tax? · Horizontal equity, personal deductions'],
    households: [
      hh('A', ['1인 가구', 'Single'], ['연봉 5,000만원, 부양가족 없음.', 'Salary 50 million won, no dependents.'], 5000),
      hh('B', ['외벌이 4인', 'Single earner, family of four'], ['연봉 5,000만원, 배우자와 자녀 2명(10살, 5살)을 부양.', 'Salary 50 million won; supports a spouse and two children (10 and 5).'], 5000, FAM4),
      hh('C', ['외벌이 6인', 'Single earner, family of six'], ['연봉 5,000만원, 배우자, 자녀 3명(2명은 8세 이상), 75세 어머니를 부양.', 'Salary 50 million won; supports a spouse, three children (two aged 8+) and a 75-year-old mother.'], 5000,
        { spouse: true, kids: 3, kids8: 2, parents: 1, elderly: 1 }),
    ],
  },
  {
    title: ['2. 외벌이 대 맞벌이', '2. One earner vs two earners'],
    question: ['가구소득 8,000만원이 같다면 세금도 같을까? (가구 B + C = 맞벌이 부부) · 개인 단위 과세, 누진세', 'Same household income of 80 million won, same tax? (B + C = one dual-earner couple) · Individual tax unit, progressivity'],
    households: [
      hh('A', ['외벌이', 'Single earner'], ['혼자 8,000만원을 벌어 배우자와 자녀 2명을 부양.', 'Earns 80 million won alone; supports a spouse and two children.'], 8000, FAM4),
      hh('B', ['맞벌이 배우자 1', 'Dual earner, spouse 1'], ['연봉 4,000만원, 자녀 2명의 공제를 받음. 가구 C와 부부.', 'Salary 40 million won; claims both children. Married to household C.'], 4000, { kids: 2, kids8: 1 }),
      hh('C', ['맞벌이 배우자 2', 'Dual earner, spouse 2'], ['연봉 4,000만원. 가구 B와 부부.', 'Salary 40 million won. Married to household B.'], 4000),
    ],
  },
  {
    title: ['3. 세율 구간 오르기', '3. Climbing the brackets'],
    question: ['소득이 오르면 세금은 어떻게 늘어날까? · 한계세율 대 실효세율', 'How does tax grow with income? · Marginal vs effective rates'],
    households: [
      hh('A', ['연봉 3,000만원', 'Salary 30m'], ['외벌이 4인 가구: 배우자, 자녀 2명.', 'Single earner, family of four: spouse and two children.'], 3000, FAM4),
      hh('B', ['연봉 7,000만원', 'Salary 70m'], ['같은 가족, 연봉만 다름.', 'Same family, different salary.'], 7000, FAM4),
      hh('C', ['연봉 1억 5,000만원', 'Salary 150m'], ['같은 가족, 연봉만 다름.', 'Same family, different salary.'], 15000, FAM4),
    ],
  },
  {
    title: ['4. 1억 2,000만원의 절벽', '4. The 120-million-won cliff'],
    question: ['연봉 100만원 인상의 실제 부담은? · 근로소득세액공제 한도 축소', 'What does a 1-million-won raise really cost? · Phase-out of the wage income tax credit limit'],
    households: [
      hh('A', ['연봉 1억 1,500만원', 'Salary 115m'], ['배우자와 자녀 1명(8세 이상).', 'Spouse and one child aged 8+.'], 11500, { spouse: true, kids: 1, kids8: 1 }),
      hh('B', ['연봉 1억 2,000만원', 'Salary 120m'], ['같은 가족, 연봉만 다름.', 'Same family, different salary.'], 12000, { spouse: true, kids: 1, kids8: 1 }),
      hh('C', ['연봉 1억 3,000만원', 'Salary 130m'], ['같은 가족, 연봉만 다름.', 'Same family, different salary.'], 13000, { spouse: true, kids: 1, kids8: 1 }),
    ],
  },
  {
    title: ['5. 어떻게 쓰느냐가 중요하다', '5. How you pay matters'],
    question: ['같은 2,500만원을 어떤 수단으로 쓰느냐에 따라 세금이 달라질까? · 카드 공제율과 최저사용금액', 'Does the way you spend the same 25 million won change your tax? · Card deduction rates and the 25% threshold'],
    households: [
      hh('A', ['신용카드만', 'Credit card only'], ['연봉 5,000만원, 2,500만원을 모두 신용카드로.', 'Salary 50 million won; spends all 25 million won by credit card.'], 5000, { credit: 2500 }),
      hh('B', ['신용 + 체크', 'Credit + debit'], ['신용카드 1,250만원, 체크카드 1,250만원.', 'Credit card 12.5m, debit card 12.5m won.'], 5000, { credit: 1250, debit: 1250 }),
      hh('C', ['시장·교통 활용', 'Markets and transit'], ['신용 1,250, 체크 650, 전통시장 300, 대중교통 300만원.', 'Credit 12.5m, debit 6.5m, traditional markets 3m, public transport 3m won.'], 5000,
        { credit: 1250, debit: 650, market: 300, transit: 300 }),
    ],
  },
  {
    title: ['6. 300만원을 어디에 저축할까?', '6. Saving 3 million won: which product?'],
    question: ['같은 300만원 저축이 세금을 얼마나 줄일까? · 소득공제 대 세액공제', 'How much tax does the same 3 million won of saving cut? · Deduction vs credit'],
    households: [
      hh('A', ['저축 없음', 'No saving'], ['연봉 5,000만원, 1인 가구.', 'Salary 50 million won, single.'], 5000),
      hh('B', ['주택청약저축', 'Housing subscription'], ['주택청약저축에 300만원 납입(소득공제).', 'Puts 3 million won into housing subscription savings (deduction).'], 5000, { housingSavings: 300 }),
      hh('C', ['연금저축', 'Pension savings'], ['연금저축에 300만원 납입(세액공제).', 'Puts 3 million won into pension savings (credit).'], 5000, { pensionAccount: 300 }),
    ],
  },
  {
    title: ['7. 자녀와 출산', '7. Children and births'],
    question: ['자녀가 늘거나 아이가 태어나면 세금은 얼마나 줄까? · 자녀·출산 세액공제', 'How much does tax fall with more children or a birth? · Child and birth credits'],
    households: [
      hh('A', ['자녀 1명', 'One child'], ['연봉 6,000만원, 배우자와 자녀 1명(8세 이상).', 'Salary 60 million won; spouse and one child aged 8+.'], 6000, { spouse: true, kids: 1, kids8: 1 }),
      hh('B', ['자녀 3명', 'Three children'], ['배우자와 자녀 3명(모두 8세 이상).', 'Spouse and three children, all aged 8+.'], 6000, { spouse: true, kids: 3, kids8: 3 }),
      hh('C', ['자녀 2명 + 셋째 출생', 'Two children + newborn'], ['배우자, 자녀 2명(8세 이상), 올해 태어난 셋째.', 'Spouse, two children aged 8+, and a third child born this year.'], 6000,
        { spouse: true, kids: 3, kids8: 2, newborn: 3 }),
    ],
  },
  {
    title: ['8. 부모 부양', '8. Caring for parents'],
    question: ['노부모를 모시면 세금은 어떻게 달라질까? · 경로우대·장애인 공제, 의료비 세액공제', 'How does supporting an elderly parent change tax? · Elderly and disability deductions, medical credit'],
    households: [
      hh('A', ['부양가족 없음', 'No dependents'], ['연봉 6,000만원, 1인 가구.', 'Salary 60 million won, single.'], 6000),
      hh('B', ['75세 어머니 부양', 'Supports mother, 75'], ['소득이 없는 75세 어머니를 부양.', 'Supports a 75-year-old mother with no income.'], 6000, { parents: 1, elderly: 1 }),
      hh('C', ['장애가 있는 어머니', 'Mother with a disability'], ['75세 장애인 어머니를 부양, 의료비 800만원.', 'Supports a 75-year-old mother with a disability; medical bills of 8 million won.'], 6000,
        { parents: 1, elderly: 1, disabled: 1, medicalSelf: 800 }),
    ],
  },
  {
    title: ['9. 외국인 단일세율', '9. The foreign flat rate'],
    question: ['19% 단일세율은 누구에게 유리할까? · 단일세 대 누진세', 'Who gains from the 19% flat rate? · Flat vs progressive tax'],
    households: [
      hh('A', ['연봉 4,000만원 가족', 'Family, salary 40m'], ['외국인 근로자, 배우자와 자녀 2명(8세 이상).', 'Foreign employee; spouse and two children aged 8+.'], 4000, { spouse: true, kids: 2, kids8: 2 }),
      hh('B', ['연봉 1억원 1인', 'Single, salary 100m'], ['외국인 근로자, 1인 가구.', 'Foreign employee, single.'], 10000),
      hh('C', ['연봉 2억 5,000만원 1인', 'Single, salary 250m'], ['외국인 근로자, 1인 가구.', 'Foreign employee, single.'], 25000),
    ],
  },
  {
    title: ['10. 쓰지 못하는 세액공제', '10. Credits that go unused'],
    question: ['저소득 가구는 세액공제를 다 받을 수 있을까? · 세액공제의 한계', 'Can low-income households use all their credits? · Limits of tax credits'],
    households: [
      hh('A', ['연봉 2,500만원', 'Salary 25m'], ['외벌이, 배우자와 자녀 2명(8세 이상).', 'Single earner; spouse and two children aged 8+.'], 2500, { spouse: true, kids: 2, kids8: 2 }),
      hh('B', ['연봉 4,000만원', 'Salary 40m'], ['같은 가족, 연봉만 다름.', 'Same family, different salary.'], 4000, { spouse: true, kids: 2, kids8: 2 }),
      hh('C', ['연봉 8,000만원', 'Salary 80m'], ['같은 가족, 연봉만 다름.', 'Same family, different salary.'], 8000, { spouse: true, kids: 2, kids8: 2 }),
    ],
  },
  {
    title: ['11. 자유 설계: 우리 모둠의 세 가구', '11. Freestyle: design your own three households'],
    question: ['세 가구가 같은 조건에서 출발합니다. 질문을 정하고, 이름·설명·입력값을 직접 바꿔 비교해 보세요. 한 번에 한 가지만 바꾸면 원인을 찾기 쉽습니다.',
      'All three households start from the same baseline. Pick a question, then edit the names, stories and inputs to compare. Changing one thing at a time makes the cause easier to see.'],
    households: ['A', 'B', 'C'].map((x) => hh(x, ['직접 설계', 'Your design'],
      ['이 가구의 이야기를 직접 써 보세요.', "Write this household's story here."], 4000)),
  },
];
let currentSet = 0;

const UNIT = { man: ['만원', '₩10k'], ppl: ['명', 'ppl'] };

const FIELDS = [
  { group: ['소득', 'Income'] },
  { key: 'salary', label: ['총급여 (연봉)', 'Gross pay (salary)'], unit: 'man', hint: ['비과세 소득을 뺀 1년 급여', 'Annual pay excluding non-taxable income'] },
  { key: 'nontax', label: ['비과세 소득', 'Non-taxable income'], unit: 'man', hint: ['예: 식대 월 20만원 이하 → 240 (p.195)', 'e.g. meal allowance up to 200,000 won a month → 240 (p.195)'] },
  { group: ['가족 (인적공제)', 'Family (personal deductions)'] },
  { key: 'spouse', label: ['배우자 공제', 'Spouse deduction'], type: 'bool', hint: ['배우자 연 소득금액 100만원 이하 (총급여만 있으면 500만원 이하)', "Spouse's annual income ≤ 1 million won (≤ 5 million won if wages only)"] },
  { key: 'kids', label: ['부양 자녀', 'Dependent children'], unit: 'ppl', hint: ['만 20세 이하', 'Aged 20 or younger'] },
  { key: 'kids8', label: ['└ 그중 만 8세 이상', '└ of whom aged 8+'], unit: 'ppl', hint: ['자녀세액공제 대상', 'Eligible for the child tax credit'] },
  { key: 'newborn', label: ['올해 출생·입양 자녀', 'Child born or adopted this year'], type: 'select', options: [['없음', 'None'], ['첫째', 'First child'], ['둘째', 'Second child'], ['셋째 이상', 'Third or later']] },
  { key: 'parents', label: ['부양 부모', 'Dependent parents'], unit: 'ppl', hint: ['만 60세 이상, 소득 100만원 이하', 'Aged 60+, income ≤ 1 million won'] },
  { key: 'elderly', label: ['└ 그중 만 70세 이상', '└ of whom aged 70+'], unit: 'ppl', hint: ['경로우대 추가공제', 'Additional deduction for the elderly'] },
  { key: 'disabled', label: ['장애인 (본인·가족)', 'Disabled (self or family)'], unit: 'ppl' },
  { key: 'woman', label: ['부녀자', 'Woman taxpayer'], type: 'bool', hint: ['여성 + (배우자 있음 또는 부양가족 있는 세대주), 근로소득금액 3천만원 이하', 'Woman with a spouse, or a household head with dependents; wage income ≤ 30 million won'] },
  { key: 'singleParent', label: ['한부모', 'Single parent'], type: 'bool', hint: ['배우자 없이 자녀 부양', 'Supports children with no spouse'] },
  { key: 'marriage', label: ['올해 혼인신고', 'Registered a marriage this year'], type: 'bool', hint: ['혼인세액공제 50만원 (평생 1회)', 'Marriage tax credit of 500,000 won (once in a lifetime)'] },
  { group: ['카드 등 사용액', 'Card and cash spending'] },
  { key: 'credit', label: ['신용카드', 'Credit card'], unit: 'man', hint: ['아래 항목 제외 일반 사용액', 'General spending other than the items below'] },
  { key: 'debit', label: ['체크카드·현금영수증', 'Debit card / cash receipts'], unit: 'man' },
  { key: 'culture', label: ['도서·공연·영화·체육', 'Books, shows, films, sports'], unit: 'man', hint: ['총급여 7천만원 이하만 30%', '30% only if gross pay ≤ 70 million won'] },
  { key: 'market', label: ['전통시장', 'Traditional markets'], unit: 'man', hint: ['40%', '40%'] },
  { key: 'transit', label: ['대중교통', 'Public transport'], unit: 'man', hint: ['40%', '40%'] },
  { group: ['저축·연금', 'Savings and pensions'] },
  { key: 'housingSavings', label: ['주택청약저축 납입액', 'Housing subscription savings'], unit: 'man', hint: ['무주택 세대주·배우자, 총급여 7천만원 이하', 'Non-homeowning household head or spouse, gross pay ≤ 70 million won'] },
  { key: 'pensionAccount', label: ['연금저축·IRP 납입액', 'Pension savings / IRP contributions'], unit: 'man', hint: ['한도 900만원', 'Limit 9 million won'] },
  { group: ['특별세액공제 지출', 'Spending for special tax credits'] },
  { key: 'insurance', label: ['보장성 보험료', 'Protection-type insurance premiums'], unit: 'man' },
  { key: 'medicalSelf', label: ['의료비: 본인·65세 이상·장애인', 'Medical: self, aged 65+, disabled'], unit: 'man', hint: ['한도 없음', 'No limit'] },
  { key: 'medicalOther', label: ['의료비: 그 외 가족', 'Medical: other family members'], unit: 'man', hint: ['한도 700만원', 'Limit 7 million won'] },
  { key: 'eduSelf', label: ['교육비: 본인 (대학원 등)', 'Education: self (e.g. graduate school)'], unit: 'man', hint: ['전액', 'Full amount'] },
  { key: 'eduKids', label: ['교육비: 자녀 (취학 전~고교)', 'Education: children (preschool to high school)'], unit: 'man', hint: ['자녀 1인당 300만원 한도', 'Limit 3 million won per child'] },
  { key: 'donation', label: ['기부금', 'Donations'], unit: 'man' },
];

/* =====================================================================
   화면 그리기
   ===================================================================== */
const num = (n) => Math.round(n).toLocaleString(LANG === 'en' ? 'en-US' : 'ko-KR');
const won = (n) => (LANG === 'en' ? '₩' + num(n) : num(n) + '원');
const manwon = (n) => (LANG === 'en'
  ? '₩' + (Math.round(n / 1e4) / 100).toLocaleString('en-US') + 'm'
  : (Math.round(n / 1000) / 10).toLocaleString('ko-KR') + '만원');
const pct = (r) => (r * 100).toFixed(1) + '%';
const COLORS = ['a', 'b', 'c'];
const short = (h) => h.name[LANG].split('·')[0].trim();
const copyPreset = (p) => ({ ...p, name: { ...p.name }, story: { ...p.story } });

let households = PRESETS.map(copyPreset);

function renderSetPicker() {
  const sel = document.getElementById('setSel');
  sel.innerHTML = SETS.map((st, k) => `<option value="${k}" ${k === currentSet ? 'selected' : ''}>${L(st.title)}</option>`).join('');
  document.getElementById('setInfo').textContent = L(SETS[currentSet].question);
}

function loadSet(k) {
  currentSet = k;
  households = SETS[k].households.map(copyPreset);
  renderSetPicker();
  renderForms();
  renderResults();
}

function renderForms() {
  const wrap = document.getElementById('forms');
  wrap.innerHTML = households.map((h, i) => `
    <div class="card hh-${COLORS[i]}">
      <div class="card-head">
        <input class="hh-name" data-i="${i}" data-key="name" value="${esc(h.name[LANG])}" aria-label="${L(['가구 이름', 'Household name'])}">
        <button class="reset" data-i="${i}" title="${L(['처음 시나리오로 되돌리기', 'Restore the original scenario'])}">↺ ${L(['초기화', 'Reset'])}</button>
      </div>
      <textarea class="story" data-i="${i}" data-key="story" rows="2" aria-label="${L(['가구 설명', 'Household description'])}">${esc(h.story[LANG])}</textarea>
      ${FIELDS.map((f) => fieldHtml(f, h, i)).join('')}
    </div>`).join('');
}

function fieldHtml(f, h, i) {
  if (f.group) return `<div class="group">${L(f.group)}</div>`;
  const id = `f-${i}-${f.key}`;
  let input;
  if (f.type === 'bool') {
    input = `<input type="checkbox" id="${id}" data-i="${i}" data-key="${f.key}" ${h[f.key] ? 'checked' : ''}>`;
  } else if (f.type === 'select') {
    input = `<select id="${id}" data-i="${i}" data-key="${f.key}">${f.options.map((o, k) =>
      `<option value="${k}" ${h[f.key] === k ? 'selected' : ''}>${L(o)}</option>`).join('')}</select>`;
  } else {
    input = `<span class="num"><input type="number" min="0" step="${f.unit === 'ppl' ? 1 : 10}" id="${id}"
      data-i="${i}" data-key="${f.key}" value="${h[f.key]}"><em>${L(UNIT[f.unit])}</em></span>`;
  }
  return `<label class="field" for="${id}"><span>${L(f.label)}${f.hint ? `<small>${L(f.hint)}</small>` : ''}</span>${input}</label>`;
}

function onInput(e) {
  const el = e.target, i = el.dataset.i, key = el.dataset.key;
  if (i === undefined || !key) return;
  const h = households[i];
  if (el.type === 'checkbox') h[key] = el.checked;
  else if (el.tagName === 'SELECT') h[key] = Number(el.value);
  else if (el.type === 'number') h[key] = Math.max(0, Number(el.value) || 0);
  else h[key][LANG] = el.value; // 이름·설명은 현재 언어로만 저장 / name and story are kept per language
  renderResults();
}

// 결과 표 행 정의: [[라벨 ko, en], 값 함수, [설명 ko, en], 스타일]
const ROWS = [
  [['① 소득', '① Income']],
  [['총급여', 'Gross pay'], (r) => won(r.gross), ['비과세 소득 제외', 'Excluding non-taxable income']],
  [['− 근로소득공제', '− Wage and salary income deduction'], (r) => won(r.eid),
    ['급여가 많을수록 공제율이 낮아짐, 최대 2,000만원 · p.229', 'Rate falls as pay rises; max 20 million won · p.229']],
  [['= 근로소득금액', '= Wage and salary income'], (r) => won(r.earned), '', 'sub'],
  [['② 소득공제', '② Income deductions']],
  [['− 기본공제', '− Basic deduction'], (r) => `${won(r.basic)} <small>(${r.persons}${L(['명', r.persons === 1 ? ' person' : ' persons'])})</small>`,
    ['본인·배우자·부양가족 1인당 150만원 · p.235', '1.5 million won per taxpayer, spouse and dependent · p.235']],
  [['− 추가공제', '− Additional deductions'], (r) => won(r.extra),
    ['경로우대 100만, 장애인 200만, 부녀자 50만, 한부모 100만 · p.237', 'Aged 70+ 1m, disabled 2m, woman 0.5m, single parent 1m won · p.237']],
  [['− 국민연금', '− National Pension'], (r) => won(r.pension), ['근로자 부담분 4.5% · p.237', 'Employee share 4.5% · p.237']],
  [['− 건강·장기요양·고용보험', '− Health, long-term care, employment insurance'], (r) => won(r.social),
    ['특별소득공제 (보험료) · p.237', 'Special income deduction (premiums) · p.237']],
  [['− 신용카드 등', '− Credit cards etc.'], (r) => won(r.card),
    ['총급여 25% 초과분의 15·30·40%, 기본한도 + 추가한도 · p.241~243', '15/30/40% of spending above 25% of gross pay; basic + additional limits · pp.241–243']],
  [['− 주택청약저축', '− Housing subscription savings'], (r) => won(r.housing),
    ['납입액(300만원 한도)의 40% · p.29', '40% of contributions (up to 3 million won) · p.29']],
  [['= 과세표준', '= Tax base'], (r) => won(r.taxBase), ['이 금액에 누진세율을 적용', 'The progressive rates apply to this amount'], 'sub'],
  [['③ 세액 계산', '③ Tax computation']],
  [['산출세액', 'Computed tax'], (r) => `${won(r.calcTax)} <small>(${L(['최고 ', 'top '])}${pct(r.marginalRate)}${L([' 구간', ' bracket'])})</small>`,
    ['과세표준 × 구간별 세율 · p.245', 'Tax base × bracket rates · p.245']],
  [['− 근로소득세액공제', '− Wage and salary income tax credit'], (r) => won(r.earnedCredit),
    ['산출세액의 55%/30%, 급여 따라 한도 · p.255', '55%/30% of computed tax; limit depends on pay · p.255']],
  [['− 자녀세액공제', '− Child tax credit'], (r) => won(r.kidCredit),
    ['만 8세 이상 자녀: 25만 / 55만 / +40만 · p.257', 'Children aged 8+: 250k / 550k / +400k won · p.257']],
  [['− 출산·입양 세액공제', '− Birth and adoption credit'], (r) => won(r.newbornCredit),
    ['첫째 30만, 둘째 50만, 셋째 이상 70만 · p.257', 'First 300k, second 500k, third or later 700k won · p.257']],
  [['− 혼인세액공제', '− Marriage tax credit'], (r) => won(r.marriage),
    ['2024~2026년 혼인신고, 평생 1회 · p.265', 'Marriage registered in 2024–2026, once in a lifetime · p.265']],
  [['− 연금계좌세액공제', '− Pension account tax credit'], (r) => won(r.pensionAcct),
    ['납입액의 15% (총급여 5,500만원 초과 12%) · p.257', '15% of contributions (12% if gross pay > 55 million won) · p.257']],
  [['− 특별/표준 세액공제', '− Special / standard tax credit'],
    (r) => `${won(r.specialCredit)} <small>(${r.useStandard ? L(['표준', 'standard']) : L(['항목별', 'itemized'])})</small>`,
    ['보험료·의료비·교육비·기부금 합계 또는 표준 13만원 · p.259~263', 'Insurance, medical, education, donations, or the standard 130,000 won · pp.259–263']],
  [['　└ 보험료 · 의료비', '　└ Insurance · medical'], (r) => `${won(r.insuranceCredit)}<small>${won(r.medicalCredit)}</small>`,
    ['12% · 총급여 3% 초과분의 15%', '12% · 15% of amount above 3% of gross pay'], 'detail'],
  [['　└ 교육비 · 기부금', '　└ Education · donations'], (r) => `${won(r.eduCredit)}<small>${won(r.donationCredit)}</small>`,
    ['15% · 15% (1천만원 초과분 30%)', '15% · 15% (30% above 10 million won)'], 'detail'],
  [['= 결정세액 (소득세)', '= Final tax (income tax)'], (r) => won(r.incomeTax), ['0원 아래로는 내려가지 않음', 'Cannot fall below zero'], 'sub'],
  [['+ 지방소득세', '+ Local income tax'], (r) => won(r.localTax), ['소득세의 10%', '10% of income tax']],
  [['= 총 세금', '= Total tax'], (r) => won(r.totalTax), '', 'total'],
  [['④ 비교 지표', '④ Indicators']],
  [['실효세율', 'Effective rate'], (r) => pct(r.effectiveRate), ['총 세금 ÷ 총급여', 'Total tax ÷ gross pay'], 'hl'],
  [['한계세율 (소득세)', 'Marginal rate (income tax)'], (r) => pct(r.marginalRate),
    ['과세표준의 마지막 1원에 붙는 세율', 'Rate on the last won of the tax base'], 'hl'],
  [['연 실수령액', 'Annual take-home pay'], (r) => won(r.takeHome),
    ['총급여 + 비과세 − 4대보험 − 세금', 'Gross pay + non-taxable − social insurance − tax']],
  [['월 실수령액', 'Monthly take-home pay'], (r) => won(r.takeHome / 12), '', 'hl'],
  [['연봉 100만원 인상 시 추가 세금', 'Extra tax if salary rises by 1 million won'], (r, i) => {
    const up = calc({ ...households[i], salary: households[i].salary + 100 });
    return `${won(up.totalTax - r.totalTax)} <small>(${L(['실수령 +', 'take-home +'])}${manwon(up.takeHome - r.takeHome)})</small>`;
  }, ['실제 한계 부담: 세액공제 한도 변화까지 반영', 'Actual marginal burden, including changes in credit limits']],
  [['참고: 외국인 단일세율 19%라면?', 'For reference: foreign flat rate of 19%?'],
    (r) => `${won(r.flatTotal)} <small>(${r.flatTotal < r.totalTax ? L(['단일세율 유리', 'flat rate better']) : L(['누진세율 유리', 'progressive better'])})</small>`,
    ['비과세 포함 총급여 × 19% + 지방세, 공제 없음 · p.147', 'Gross pay incl. non-taxable × 19% + local tax, no deductions · p.147']],
];

function renderResults() {
  const res = households.map(calc);

  // 요약 카드
  document.getElementById('summary').innerHTML = res.map((r, i) => `
    <div class="card stat hh-${COLORS[i]}">
      <h3>${esc(households[i].name[LANG])}</h3>
      <div class="big">${won(r.totalTax)}</div>
      <div class="cap">${L(['연간 총 세금 (소득세 + 지방소득세)', 'Annual total tax (income tax + local income tax)'])}</div>
      <dl>
        <dt>${L(['실효세율', 'Effective rate'])}</dt><dd>${pct(r.effectiveRate)}</dd>
        <dt>${L(['한계세율', 'Marginal rate'])}</dt><dd>${pct(r.marginalRate)}</dd>
        <dt>${L(['월 실수령액', 'Monthly take-home'])}</dt><dd>${won(r.takeHome / 12)}</dd>
      </dl>
    </div>`).join('');

  // 소득 구성 막대
  const max = Math.max(...res.map((r) => r.gross + r.nontax), 1);
  document.getElementById('bars').innerHTML = res.map((r, i) => {
    const total = r.gross + r.nontax;
    const seg = (v, cls, label) => v > 0
      ? `<span class="seg ${cls}" style="width:${(v / max) * 100}%" title="${label} ${won(v)}"></span>` : '';
    return `<div class="bar-row"><div class="bar-label">${esc(short(households[i]))}</div>
      <div class="bar">${seg(r.takeHome, 'keep', L(['실수령액', 'Take-home pay']))}${seg(r.pension + r.social, 'ins', L(['4대보험', 'Social insurance']))}${seg(r.totalTax, 'tax', L(['세금', 'Tax']))}</div>
      <div class="bar-total">${manwon(total)}</div></div>`;
  }).join('');

  // 단계별 표
  const head = `<thead><tr><th>${L(['계산 단계', 'Step'])}</th>${households.map((h, i) =>
    `<th class="hh-${COLORS[i]}">${esc(short(h))}</th>`).join('')}</tr></thead>`;
  const body = ROWS.map(([label, fn, hint, cls]) => {
    if (!fn) return `<tr class="sec"><th colspan="4">${L(label)}</th></tr>`;
    return `<tr class="${cls || ''}"><th>${L(label)}${hint ? `<small>${L(hint)}</small>` : ''}</th>${
      res.map((r, i) => `<td>${fn(r, i)}</td>`).join('')}</tr>`;
  }).join('');
  document.getElementById('steps').innerHTML = head + `<tbody>${body}</tbody>`;

  // 누진세율 구간 표
  let prev = 0;
  const brRows = LAW.brackets.map(([top, rate, ded], b) => {
    const range = top === Infinity ? L([`${manwon(prev)} 초과`, `Over ${manwon(prev)}`]) : `${manwon(prev)} ~ ${manwon(top)}`;
    prev = top;
    return `<tr><th>${range}</th><td>${pct(rate)}</td><td>${won(ded)}</td>${res.map((r, i) => {
      const p = r.parts[b];
      const on = p.amt > 0 ? `on hh-${COLORS[i]}` : '';
      return `<td class="${on}${b === r.topIdx && p.amt > 0 ? ' top' : ''}">${p.amt > 0 ? `${manwon(p.amt)}<small>${L(['세금 ', 'tax '])}${won(p.tax)}</small>` : '–'}</td>`;
    }).join('')}</tr>`;
  }).join('');
  document.getElementById('brackets').innerHTML = `<thead><tr><th>${L(['과세표준 구간', 'Tax base bracket'])}</th><th>${L(['세율', 'Rate'])}</th><th>${L(['누진공제', 'Progressive deduction'])}</th>${
    households.map((h, i) => `<th class="hh-${COLORS[i]}">${esc(short(h))}</th>`).join('')}</tr></thead><tbody>${brRows}</tbody>`;
}

function esc(s) {
  return String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
}

const TITLE = ['근로소득세 계산기 · 세 가구 비교', 'Korean Wage Income Tax Calculator · Three Households'];

function setLang(lang, save) {
  LANG = lang === 'en' ? 'en' : 'ko';
  document.documentElement.lang = LANG;
  document.title = L(TITLE);
  document.querySelectorAll('[data-set-lang]').forEach((b) =>
    b.setAttribute('aria-pressed', String(b.dataset.setLang === LANG)));
  document.querySelectorAll('[data-keep-lang]').forEach((a) => { a.href = a.getAttribute('href').split('?')[0] + '?lang=' + LANG; });
  if (save) {
    try { localStorage.setItem('taxpbl-lang', LANG); } catch (e) { /* 저장 불가 시 무시 */ }
    try { const u = new URL(location.href); u.searchParams.set('lang', LANG); history.replaceState(null, '', u); } catch (e) { /* ignore */ }
  }
  renderSetPicker();
  renderForms();
  renderResults();
}

function initialLang() {
  const q = new URLSearchParams(location.search).get('lang');
  if (q === 'en' || q === 'ko') return q;
  try { const s = localStorage.getItem('taxpbl-lang'); if (s) return s; } catch (e) { /* ignore */ }
  return 'ko';
}

function init() {
  setLang(initialLang(), false);
  const forms = document.getElementById('forms');
  forms.addEventListener('input', onInput);
  forms.addEventListener('change', onInput);
  forms.addEventListener('click', (e) => {
    if (!e.target.classList.contains('reset')) return;
    const i = e.target.dataset.i;
    households[i] = copyPreset(SETS[currentSet].households[i]);
    renderForms();
    renderResults();
  });
  document.querySelectorAll('[data-set-lang]').forEach((b) =>
    b.addEventListener('click', () => setLang(b.dataset.setLang, true)));
  document.getElementById('setSel').addEventListener('change', (e) => loadSet(Number(e.target.value)));
}

if (typeof document !== 'undefined') init();
if (typeof module !== 'undefined') module.exports = { calc, PRESETS, SETS };
