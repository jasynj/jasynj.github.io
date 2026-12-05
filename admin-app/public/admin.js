const who = document.querySelector("[data-who]");

try {
  const res = await fetch("/api/me");
  if (!res.ok) throw new Error(`${res.status}`);
  const { email } = await res.json();
  who.textContent = `Signed in as ${email}`;
} catch {
  who.textContent = "Sign-in couldn't be confirmed. Reload the page.";
}
