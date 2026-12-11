const fs = require('node:fs');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
const destination = path.join(root, 'dist');
fs.mkdirSync(destination, {recursive: true});
for (const file of ['index.html', '.nojekyll', 'styles.css', 'app.js', 'data.js', 'README.md', 'vendor', 'examples', 'docs']) {
  fs.cpSync(path.join(root, file), path.join(destination, file), {recursive: true});
}
console.log('静态网页已生成到 dist/');
