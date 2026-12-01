export type AccessTeammate = {
  name: string;
  email: string;
};

const emailPattern = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function filledTeammates(people: AccessTeammate[]): AccessTeammate[] {
  return people
    .map((person) => ({ name: person.name.trim(), email: person.email.trim() }))
    .filter((person) => person.name || person.email);
}

export function accessTeamError(email: string, people: AccessTeammate[]): string {
  const filled = filledTeammates(people);
  if (filled.some((person) => !person.name || !person.email)) {
    return "Enter a name and email for each person.";
  }
  if (filled.some((person) => !emailPattern.test(person.email))) {
    return "Enter a valid email for each person.";
  }
  const emails = [email.trim().toLowerCase(), ...filled.map((person) => person.email.toLowerCase())];
  if (emails.some((value) => !value) || new Set(emails).size !== emails.length) {
    return "Use a different email for each person.";
  }
  return "";
}
