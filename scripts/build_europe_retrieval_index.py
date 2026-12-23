#!/usr/bin/env python3
"""Build retrieval chunks solely from the exported public facts and evidence IDs."""
import sys
sys.dont_write_bytecode = True
import json
from collections import defaultdict
from datetime import datetime, timezone
from pathlib import Path
from export_europe import DATA, digest, make_manifest, UNKNOWN

RETRIEVAL = DATA / 'retrieval'


def read(name):
    return json.loads((DATA/name).read_text(encoding='utf-8'))


def render(value, label=''):
    if isinstance(value, dict):
        return '\n'.join(render(v, k) for k,v in value.items() if k not in ('sourceIds','sources','sourceFields','legacyProgram','legacyFields'))
    if isinstance(value, list):
        return label+'：'+'；'.join(str(v) for v in value) if value else label+'：'+UNKNOWN
    return (label+'：' if label else '')+(str(value) if value is not None else UNKNOWN)


def write_chunks(filename, chunks):
    dest=RETRIEVAL/filename
    with dest.open('w',encoding='utf-8',newline='\n') as f:
        for line in chunks:f.write(json.dumps(line,ensure_ascii=False,separators=(',',':'),allow_nan=False)+'\n')
    return {'path':filename,'records':len(chunks),'bytes':dest.stat().st_size,'sha256':digest(dest)}


def main():
    RETRIEVAL.mkdir(exist_ok=True)
    schools=read('schools.json'); masters=read('programs.json'); phd=read('doctoral_programs.json'); sources=read('sources.json')
    school_by_id={x['id']:x for x in schools}
    links=defaultdict(list)
    for source in sources:
        for ref in source['references']:
            links[(ref['entityType'],ref['entityId'])].append((source['id'],ref['fields']))
    def ids(entity_type,eid,include=()):
        return sorted({sid for sid,fields in links[(entity_type,eid)] if not include or any(any(w in field for w in include) for field in fields)})
    def chunk(record,typ,section,lines,source_ids,metadata):
        eid=record['id']; return {'chunkId':eid+'::'+section,'documentId':eid,'entityType':typ,'entityId':eid,'section':section,'title':record['name'],'text':'\n'.join([record['name'],*lines]),'sourceIds':sorted(set(source_ids)),'metadata':metadata}
    sc=[];mc=[];pc=[]
    for s in schools:
        md={'isActive':True,'schoolId':s['id'],'country':s['country'],'qualificationStatus':s['qualification']['status']}
        sc.append(chunk(s,'school','qualification',[render(s['europe']['chineseName'],'学校中文名'),render(s['rankings']),render(s['qualification']),render(s['counts']),render(s['europe']['lingnanEvidence'],'岭院关系'),render(s['europe']['workVisa'],'工作签证')],ids('school',s['id']),md))
    for p in masters:
        e=p['europe']; sid=p['schoolId']; source_ids=ids('master',p['id']); md={'isActive':True,'schoolId':sid,'country':school_by_id[sid]['country'],'kind':'master','degreeType':p['identity']['degreeType'],'cultivationType':p['identity']['cultivationType'],'careerTracks':p['identity']['careerTracks'],'infoStatus':p['recommendation']['infoStatus'],'recommendationLevel':p['recommendation']['level'],'intakeYear':e['intakeYear'],'intakeAvailability':e['intakeAvailability'],'recommendationEligible':p['recommendation']['level']!='待核验' and e['intakeAvailability']!='closed'}
        mc.append(chunk(p,'master','identity',[render(p['identity']),render(p['delivery']),render(p['curriculum']),render(e['costs']),render(p['recommendation']),render(e['workVisa']),render(e['cultivationBasis'],'培养类型依据')],(ids('master',p['id'],('项目官网','项目学费','汇率','预算','活动','课程','工作政策','rankings','legacyProgram','europe.costs','申请费')) or source_ids),dict(md)))
        admission_ids=p['admissions']['sourceIds']+ids('master',p['id'],('application_rules','申请流程','语言要求','奖学金','本科与先修','标化','申请费','applicationFee'))
        mc.append(chunk(p,'master','admissions',[render(p['admissions']),render(e['applicationProcess']),render(e['lingnan']['fitAnalysis'],'申请侧重点（分析）'),render(e['lingnan']['analysisBasis'],'分析依据'),render(e['ruleIds'],'结构化规则ID（需核对reconciliation和适用范围）')],admission_ids,dict(md,ruleIds=e['ruleIds'])))
        mc.append(chunk(p,'master','outcomes',[render(p['outcomes']),render(e['lingnan']['relationshipSummary'],'岭院关系'),render(e['lingnan']['caseSummary'],'公开、脱敏案例摘要（仅供参考）'),render(e['lingnan']['evidenceStatus'],'证据状态'),render(e['lingnan']['caseIds'],'证据记录ID')],p['outcomes']['sourceIds']+ids('master',p['id'],('案例','岭院关联','cases_and_partnerships')),dict(md,caseIds=e['lingnan']['caseIds'])))
    for p in phd:
        e=p['europe'];sid=p['schoolId'];md={'isActive':True,'schoolId':sid,'country':school_by_id[sid]['country'],'kind':'doctoral','cultivationType':p['cultivationType'],'infoStatus':p['provenance']['infoStatus'],'eligibilityClassification':e['qualificationEvidence']['classification'],'routeType':e['routeType'],'intakeYear':e['intakeYear']}
        src=p['provenance']['sourceIds']
        pc.append(chunk(p,'doctoral','admissions',[render(p['admission']),render(e['qualificationEvidence']),render(e['routeType'],'完整培养路径'),render(e['applicationFlow'],'申请流程'),render(e['researchProposal'],'研究计划'),render(e['writingSample'],'论文样本'),render(e['interview'],'面试'),render(e['progressionConditions'],'升读要求')],src,dict(md)))
        pc.append(chunk(p,'doctoral','funding_outcomes',[render(p['funding']),render(e['fundingOriginal'],'资助原币'),render(e['fundingCnyReference'],'人民币参考'),render(e['fundingDuration'],'保证/期限'),render(e['assistantships'],'助研/助教'),render(p['outcomes']),render(p['provenance']['riskNotes'],'缺口')],src,dict(md)))
    entries=[write_chunks('school_chunks.jsonl',sc),write_chunks('master_chunks.jsonl',mc),write_chunks('doctoral_chunks.jsonl',pc)]
    manifest={'datasetId':'europe-masters-match-retrieval','schemaVersion':'1.0.0-europe.1','generatedAt':datetime.now(timezone.utc).isoformat(timespec='seconds'),'chunksTotal':len(sc)+len(mc)+len(pc),'counts':{'school':len(sc),'master':len(mc),'doctoral':len(pc)},'files':entries,'derivation':'仅由正式院校、硕士、博士主记录及其已关联来源派生；归档排除。'}
    (RETRIEVAL/'manifest.json').write_text(json.dumps(manifest,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
    make_manifest()
    print(json.dumps(manifest['counts'],ensure_ascii=False))

if __name__=='__main__':main()
