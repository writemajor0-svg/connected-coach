// Install the add-on in a supplied working copy. Only create a new entry page.
import {readFileSync,copyFileSync,writeFileSync,constants,existsSync} from 'node:fs'
import {resolve,join} from 'node:path'
if(!process.argv[2])throw Error('Select the directory containing your original index.html.')
const dir=resolve(process.argv[2]),entry=join(dir,'connected.html'),script=join(dir,'connected-coach.js')
const page=readFileSync(join(dir,'index.html'),'utf8')
if(!/Retro Bowl Ultimate/i.test(page)||!/<head(?:\s[^>]*)?>/i.test(page))throw Error('Expected the original game entry page.')
if(existsSync(entry)||existsSync(script))throw Error('Previous add-on files are present. No files replaced.')
copyFileSync(new URL('../docs/connected-coach.js',import.meta.url),script,constants.COPYFILE_EXCL)
writeFileSync(entry,page.replace(/<head(?:\s[^>]*)?>/i,tag=>tag+'<script src="/connected-coach.js"></script>'),{flag:'wx'})
console.log('Launch /connected.html from localhost. The original index.html is unchanged.')
