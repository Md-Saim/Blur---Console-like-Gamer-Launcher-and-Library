const { Vibrant } = require('node-vibrant/node');
const https = require('https');

async function test() {
  const coverUrl = 'https://steamcdn-a.akamaihd.net/steam/apps/1091500/library_600x900.jpg'; // Cyberpunk 2077 or something
  try {
    const imgBuffer = await new Promise((resolve, reject) => {
      https.get(coverUrl, (res) => {
        if (res.statusCode !== 200) {
          reject(new Error(`Failed to fetch image: ${res.statusCode}`));
          return;
        }
        const data = [];
        res.on('data', (chunk) => data.push(chunk));
        res.on('end', () => resolve(Buffer.concat(data)));
      }).on('error', reject);
    });

    console.log('Buffer size:', imgBuffer.length);
    const palette = await Vibrant.from(imgBuffer).getPalette();
    console.log('Colors:', palette);
  } catch (err) {
    console.error('Error:', err.message);
  }
}
test();
