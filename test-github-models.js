const https = require('https');
const fs = require('fs');

const TOKEN = 'ghp_YOUR_TOKEN_HERE';
const MODEL = 'gpt-4o-mini';

const data = JSON.stringify({
  messages: [
    { role: 'system', content: 'You are an expert web developer. Output only raw HTML code for the requested page. Do not use markdown blocks.' },
    { role: 'user', content: 'Create a simple, beautiful, and modern login webpage using HTML and CSS.' }
  ],
  model: MODEL,
  temperature: 0.2,
  max_tokens: 2000
});

const options = {
  hostname: 'models.inference.ai.azure.com',
  path: '/chat/completions',
  method: 'POST',
  headers: {
    'Content-Type': 'application/json',
    'Authorization': `Bearer ${TOKEN}`,
    'Content-Length': data.length
  }
};

console.log(`[Test] Sending request to GitHub Models API using ${MODEL}...`);

const req = https.request(options, (res) => {
  let responseData = '';

  res.on('data', (chunk) => {
    responseData += chunk;
  });

  res.on('end', () => {
    if (res.statusCode !== 200) {
      console.error(`[Error] API returned status ${res.statusCode}`);
      console.error(responseData);
      process.exit(1);
    }

    try {
      const json = JSON.parse(responseData);
      const content = json.choices[0].message.content;
      
      console.log('[Test] Successfully received response from model!');
      
      fs.writeFileSync('simple-login.html', content, 'utf8');
      console.log('[Test] Saved the generated login page to simple-login.html');
      
    } catch (e) {
      console.error('[Error] Failed to parse response:', e.message);
    }
  });
});

req.on('error', (error) => {
  console.error('[Error] Request failed:', error);
});

req.write(data);
req.end();
