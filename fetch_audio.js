const https = require('https');
const fs = require('fs');
const path = require('path');

const fetchMp3 = (query, filename) => {
  return new Promise((resolve, reject) => {
    https.get(`https://pixabay.com/sound-effects/search/${encodeURIComponent(query)}/`, (res) => {
      let data = '';
      res.on('data', chunk => data += chunk);
      res.on('end', () => {
        // Regex to find mp3 urls in Pixabay's HTML
        const match = data.match(/https:\/\/cdn\.pixabay\.com\/audio\/[^\s"']+\.mp3/i) || 
                      data.match(/https:\/\/cdn\.pixabay\.com\/download\/audio\/[^\s"']+\.mp3/i);
        if (match) {
          console.log(`Found MP3 for "${query}":`, match[0]);
          const file = fs.createWriteStream(path.join(__dirname, 'assets', filename));
          https.get(match[0], response => {
            response.pipe(file);
            file.on('finish', () => {
              file.close();
              resolve(match[0]);
            });
          }).on('error', reject);
        } else {
          console.log(`No MP3 found for "${query}"`);
          resolve(null);
        }
      });
    }).on('error', reject);
  });
};

async function run() {
  if (!fs.existsSync(path.join(__dirname, 'assets'))) {
    fs.mkdirSync(path.join(__dirname, 'assets'));
  }
  await fetchMp3('whoosh deep metal', 'entrance.mp3');
  await fetchMp3('swoosh 07', 'swoosh.mp3');
  console.log('Done!');
}
run();
