-- Employees, dated tax rules and monthly payroll runs.
CREATE TABLE fin_employees (
  id TEXT PRIMARY KEY, name TEXT NOT NULL, personal_id TEXT, position TEXT,
  base_salary_minor INTEGER NOT NULL DEFAULT 0, pension INTEGER NOT NULL DEFAULT 1,
  ai_consent_at INTEGER, start_date TEXT, active INTEGER NOT NULL DEFAULT 1, created INTEGER NOT NULL);

-- value_bp: rate in basis points (2000 = 20%); for flags 1/0. The newest row with effective_from <= period applies.
CREATE TABLE fin_tax_rules (
  key TEXT NOT NULL, effective_from TEXT NOT NULL, value_bp INTEGER NOT NULL,
  source TEXT NOT NULL DEFAULT '', verified_by TEXT, verified_at INTEGER, PRIMARY KEY (key, effective_from));
INSERT INTO fin_tax_rules (key, effective_from, value_bp, source) VALUES
  ('income_tax', '2000-01-01', 2000, 'საშემოსავლო გადასახადი 20% — PwC Worldwide Tax Summaries: Georgia, Individual (taxsummaries.pwc.com/georgia/individual/taxes-on-personal-income). გადასამოწმებელია rs.ge / ბუღალტერთან.'),
  ('pension_employee', '2019-01-01', 200, 'დაგროვებითი პენსია, დასაქმებული 2% — PwC: Georgia, Other taxes (taxsummaries.pwc.com/georgia/individual/other-taxes). გადასამოწმებელია pensions.ge-ზე.'),
  ('pension_employer', '2019-01-01', 200, 'დაგროვებითი პენსია, დამსაქმებელი 2% — იგივე წყარო. გადასამოწმებელია pensions.ge-ზე.'),
  ('pension_deductible', '2019-01-01', 1, 'დასაქმებულის 2% აკლდება საშემოსავლოს ბაზას (1 = კი). წყარო მესამე მხარისაა, გადასამოწმებელია ბუღალტერთან.');

CREATE TABLE fin_payroll_runs (
  id TEXT PRIMARY KEY, period TEXT NOT NULL UNIQUE, date TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('draft','posted')),
  entry_id TEXT CHECK (entry_id IS NULL OR entry_id <> 'stale'),
  paid_entry_id TEXT CHECK (paid_entry_id IS NULL OR paid_entry_id <> 'stale'),
  tax_entry_id TEXT CHECK (tax_entry_id IS NULL OR tax_entry_id <> 'stale'),
  created_by TEXT NOT NULL, created INTEGER NOT NULL);

CREATE TABLE fin_payroll_lines (
  id INTEGER PRIMARY KEY AUTOINCREMENT, run_id TEXT NOT NULL, employee_id TEXT NOT NULL,
  gross_minor INTEGER NOT NULL, pension_ee INTEGER NOT NULL, pension_er INTEGER NOT NULL,
  income_tax INTEGER NOT NULL, net_minor INTEGER NOT NULL, UNIQUE (run_id, employee_id));

INSERT INTO fin_accounts (id, code, name, type) VALUES
  ('acc-3130', '3130', 'გადასახდელი ხელფასი', 'liability'),
  ('acc-3140', '3140', 'გადასახდელი საშემოსავლო გადასახადი', 'liability'),
  ('acc-3150', '3150', 'გადასახდელი საპენსიო შენატანი', 'liability'),
  ('acc-7420', '7420', 'დამსაქმებლის საპენსიო შენატანი', 'expense');
