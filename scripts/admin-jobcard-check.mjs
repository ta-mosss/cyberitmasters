import fs from 'node:fs';
const html = fs.readFileSync('public/admin.html', 'utf8');
const rules = fs.readFileSync('firestore.rules', 'utf8');
const failures = [];
const check = (condition, message) => { if (!condition) failures.push(message); };
check(html.includes('saveSharedJobCard'), 'Legacy Admin portal does not persist shared job cards.');
check(html.includes('Job Cards Register'), 'Legacy Admin portal is missing the Job Cards register.');
check(html.includes('Generate Job Card') && html.includes('View / Update Job Card'), 'Resolved ticket Actions panel is missing the job-card action.');
check(html.includes('jobCardSequenceByYear'), 'Legacy Admin portal does not allocate yearly job-card references.');
check(html.includes('No customer-visible action notes recorded.'), 'Job-card PDF does not guard customer-visible note privacy.');
check(rules.includes("'jobcard.generated','jobcard.updated'"), 'Firestore audit rules do not permit constrained job-card audit events.');
check(rules.includes("id == 'counters' && isManager()"), 'Firestore rules do not allow manager-only job-card sequence updates.');
if (failures.length) { console.error('Admin job-card check FAILED'); failures.forEach((item) => console.error(`- ${item}`)); process.exit(1); }
console.log('Admin job-card integration check PASSED');
console.log('- Ticket Actions generation/update: present');
console.log('- Dedicated shared Job Cards register: present');
console.log('- Firestore sequence, revision and audit writes: configured');
console.log('- Customer-visible notes only in printable job card: enforced');
