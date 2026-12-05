import re
p='src/app/component/new-grid/new-grid.component.scss'
s=open(p).read()
for name in ['blockIn','plateIn','arrowsIn','skinIn']:
    i=s.index('@keyframes '+name+' {'); j=s.index('\n}\n',i)
    block=s[i:j].replace('opacity: 0;','opacity: 0;\n    visibility: visible;').replace('opacity: 1;','opacity: 1;\n    visibility: visible;')
    s=s[:i]+block+s[j:]
open(p,'w').write(s)
