const apiKey = process.env.RESEND_API_KEY;

if (!apiKey) {
  console.error("RESEND_API_KEY is missing");
  process.exit(1);
}

const payload = {
  from: "TraceMind <onboarding@resend.dev>",
  to: ["mohammedismailkhan591@gmail.com"],
  subject: "TraceMind Email Test",
  html: "<h1>TraceMind email test</h1><p>Your email integration is working!</p>",
};

console.log("Request payload:", JSON.stringify(payload, null, 2));

const response = await fetch("https://api.resend.com/emails", {
  method: "POST",
  headers: {
    Authorization: `Bearer ${apiKey.trim()}`,
    "Content-Type": "application/json",
  },
  body: JSON.stringify(payload),
});

console.log("HTTP Status:", response.status);
console.log("Response:", await response.text());

