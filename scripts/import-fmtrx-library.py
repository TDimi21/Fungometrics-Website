from pathlib import Path
import json,csv,re
import argparse
parser=argparse.ArgumentParser(description='Build bundled FMTRX picker data from the supplied database kit.')
parser.add_argument('kit', type=Path)
parser.add_argument('destinations', nargs='+', type=Path)
args=parser.parse_args()
kit=args.kit
read=lambda f:list(csv.DictReader((kit/f).open(encoding='utf-8-sig')))
rows=json.loads((kit/'drills.json').read_text())
placements=read('other_placements.csv')
result=[]
for d in rows:
 m=d['metadata']; section=m['section']; p={str(section):m['assignment']}
 p.update({r['section_id']:r['assignment'] for r in placements if int(r['drill_id'])==m['id']})
 result.append({'id':d['id'],'name':d['name'],'equipment':d['equipment'],'videoUrl':d['videoUrl'],'coachCue':d['coachCue'],'categoryGroup':d['categoryGroup'],'source':'yard-library','placements':p,'metadata':{'fmtrx_catalog_id':m['id'],'fmtrx_category_id':m['category'],'related':m['kind']=='Related','tags':m['tags'],'related_videos':m['related']}})
# Card steps for throwing, mound work and recovery are selectable options, not an auto-filled routine.
key=lambda s:re.sub(r'[^a-z0-9]','',s.lower())
for r in read('card_steps.csv'):
 sid=r['section_id']
 if int(sid)<7:continue
 match=next((d for d in result if key(d['name'])==key({'Shoulder Tube':'Shoulder Tube Oscillations'}.get(r['name'],r['name'])) and sid in d['placements']),None)
 if match:continue
 result.append({'id':f"yard-card-{sid}-{r['position']}",'name':r['name'],'equipment':'Baseball' if sid in ['7','8'] else '', 'videoUrl':'','coachCue':r['cue'],'categoryGroup':{'7':'Throwing','8':'Mound Work','9':'Recovery'}[sid],'source':'yard-library','placements':{sid:r['assignment']},'metadata':{'fmtrx_card_step':f"{sid}-{r['position']}",'is_optional':r['optional']=='1'}})
for root in args.destinations:
 (root/'fmtrxDrillCatalog.json').write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n')
print('Catalog entries:',len(result))
