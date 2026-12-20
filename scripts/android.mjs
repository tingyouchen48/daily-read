// Prepare a disposable Android project. The web directory stays untouched.
import { execFileSync } from 'node:child_process';
import { existsSync, copyFileSync, mkdirSync, readFileSync, writeFileSync, readdirSync } from 'node:fs';

const cap = command => execFileSync(process.execPath, [
  'node_modules/@capacitor/cli/bin/capacitor',command,'android'
], {stdio:'inherit'});
if(!existsSync('android/app')) cap('add');
cap('sync');
const main='android/app/src/main/';
for (const file of ['MainActivity.java','ReaderPlugin.java','DailyReadWidget.java'])
  copyFileSync('scripts/native/'+file, main+'java/app/dailyread/reader/'+file);

for (const [sub, file] of [
  ['layout', 'daily_read_widget.xml'],
  ['drawable', 'daily_read_widget_bg.xml'],
  ['xml', 'daily_read_widget_info.xml'],
]) {
  mkdirSync(main+'res/'+sub, { recursive: true });
  copyFileSync('scripts/native/res/'+sub+'/'+file, main+'res/'+sub+'/'+file);
}

const manifest = main+'AndroidManifest.xml';
let xml = readFileSync(manifest,'utf8');
if (!xml.includes('android.intent.action.TTS_SERVICE')) {
  xml = xml.replace('</manifest>',
    '<queries><intent><action android:name="android.intent.action.TTS_SERVICE" /></intent></queries>\n</manifest>');
}
if (!xml.includes('DailyReadWidget')) {
  xml = xml.replace('</application>',
    '    <receiver android:name=".DailyReadWidget" android:exported="true">\n' +
    '        <intent-filter><action android:name="android.appwidget.action.APPWIDGET_UPDATE" /></intent-filter>\n' +
    '        <meta-data android:name="android.appwidget.provider" android:resource="@xml/daily_read_widget_info" />\n' +
    '    </receiver>\n</application>');
}
writeFileSync(manifest, xml);
const feed = process.env.SITE_URL || '';
if (feed && new URL(feed).protocol !== 'https:') throw new Error('SITE_URL must use HTTPS');
writeFileSync(main+'assets/public/feed.json',JSON.stringify({feed}));
for(const density of readdirSync(main+'res').filter(n=>/^mipmap-(m|h|x{1,3}h)dpi$/.test(n))) {
  for(const name of ['ic_launcher','ic_launcher_round','ic_launcher_foreground']) {
    copyFileSync('www/icons/icon-512.png',main+'res/'+density+'/'+name+'.png');
  }
}
console.log('Android project prepared. Run the Gradle assembleDebug task in android/.');
