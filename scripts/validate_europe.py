#!/usr/bin/env python3
"""Validate exported JSON files, reproducibility, references and original input reconciliation."""
import argparse
import json
import re
import sys
from collections import Counter, defaultdict
from datetime import datetime, timezone
from pathlib import Path

sys.dont_write_bytecode = True
from jsonschema import Draft202012Validator
from export_europe import DATA, ROOT, read_csv, sheet, raw_fields, legacy_fields, digest, stable, url_list, qualification, NORTH_SCHOOL_IDS, EMAIL_RE, PHONE_RE, REDACT_RE, UNKNOWN

CHECKS=[]


def require(condition, message):
    if not condition:raise AssertionError(message)


def excluded_artifact(path):
    relative = path.relative_to(ROOT)
    if relative.parts[0] in {'build', '.git', '.superpowers'}:
        return False
    if path.suffix == '.csv' and relative.parts[:2] in {
        ('data', 'entry'), ('data', 'details'), ('data', 'discovery'), ('data', 'pilot')
    }:
        return False
    prohibited = {' .env', ' .xlsx', ' .csv', ' .docx', ' .pdf', ' .zip', ' .log', ' .pem', ' .key'}
    return (' '+path.suffix in prohibited or path.name == '.env' or '__pycache__' in path.parts)


def run(name, fn):
    try:
        detail=fn()
        CHECKS.append({'check':name,'status':'PASS','detail':detail or '通过'})
    except Exception as exc:
        CHECKS.append({'check':name,'status':'FAIL','detail':str(exc)})


def load(name):
    return json.loads((DATA/name).read_text(encoding='utf-8'))


def read_jsonl(path):
    return [json.loads(line) for line in path.read_text(encoding='utf-8').splitlines() if line.strip()]


def index(items):
    return {x['id']:x for x in items}


def validate_schema(schema, definition, data):
    # Use the original document's $defs and the requested root definition for each file.
    spec=dict(schema,**{'$ref':'#/$defs/'+definition})
    errors=list(Draft202012Validator(spec).iter_errors(data))
    require(not errors, '; '.join(f'{list(e.absolute_path)} {e.message}' for e in errors[:5]))


def main():
    parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--workbook',type=Path,default=ROOT.parent/'硕士升学项目总表（岭院通用版）.xlsx');parser.add_argument('--legacy-dir',type=Path,default=ROOT.parent/'LSE 2027-28 三表导入');parser.add_argument('--offline',action='store_true',help='validate only the package and its recorded audit, without the original input files');opts=parser.parse_args()
    try:
        files={p.relative_to(DATA).as_posix():json.loads(p.read_text(encoding='utf-8')) for p in DATA.rglob('*.json')}
        chunks={p.relative_to(DATA).as_posix():read_jsonl(p) for p in DATA.rglob('*.jsonl')}
        CHECKS.append({'check':'JSON and JSONL parsing','status':'PASS','detail':{'jsonFiles':len(files),'jsonlFiles':len(chunks),'chunks':sum(map(len,chunks.values()))}})
    except Exception as exc:
        CHECKS.append({'check':'JSON and JSONL parsing','status':'FAIL','detail':str(exc)});return report({},opts)
    schema=files['schema.json'];schools=files['schools.json'];masters=files['programs.json'];doctoral=files['doctoral_programs.json'];archive=files['archived_programs.json'];sources=files['sources.json'];rules=files['application_rules.json'];cases=files['cases_and_partnerships.json'];quality=files['data_quality.json'];manifest=files['manifest.json'];rec=quality['reconciliation'];
    sidx=index(schools);midx=index(masters);didx=index(doctoral);aidx=index(archive);ridx=index(rules);cidx=index(cases);srcidx=index(sources)
    entities={'school':sidx,'master':midx,'doctoral':didx,'archived':aidx,'applicationRule':ridx,'case':cidx}
    def schema_check():
        Draft202012Validator.check_schema(schema)
        items={'schools.json':'schoolsFile','programs.json':'masterFile','doctoral_programs.json':'doctoralFile','archived_programs.json':'archiveFile','sources.json':'sourcesFile','application_rules.json':'rulesFile','cases_and_partnerships.json':'casesFile','scope_and_sources.json':'scopeFile','base_summary.json':'summaryFile','field_mapping.json':'objectFile','data_quality.json':'objectFile','taxonomies.json':'objectFile','manifest.json':'objectFile','retrieval/manifest.json':'objectFile'}
        for name,definition in items.items():validate_schema(schema,definition,files[name])
        # Validate every chunk in array form, minimizing repeated schema setup.
        chunk_schema=dict(schema,type='array',items={'$ref':'#/$defs/chunk'})
        for name,rows in chunks.items():
            err=list(Draft202012Validator(chunk_schema).iter_errors(rows));require(not err,f'{name}: '+str(err[0]) if err else '')
        return f'{len(items)} JSON files and {sum(map(len,chunks.values()))} retrieval chunks conform to Draft 2020-12 definitions'
    run('JSON Schema validation',schema_check)
    def reconciled():
        require(len(schools)==rec['originalSchools']==59,'School total mismatch')
        require(len(masters)==rec['originalMasters']==234,'Master total mismatch')
        require(len(doctoral)+len(archive)==rec['originalDoctoralPaths']==67,'Doctoral/archive total mismatch')
        require(len(rec['doctoralDecisions'])==67,'Decision ledger incomplete')
        decision_ids={x['originalId'] for x in rec['doctoralDecisions']};require(decision_ids==set(didx)|{a['originalRecordId'] for a in archive},'Doctoral lineage mismatch')
        require(len(rec['legacyProgramMap'])==rec['legacyPrograms']==26,'Legacy programme map mismatch')
        require(rec['legacyRulesInherited']==len(rules)==rec['legacyRules']==885,'Legacy rules mismatch')
        require(sum(c['derivedFrom']=='legacy_csv' for c in cases)==rec['legacyCasesInherited']==rec['legacyCases']==62,'Legacy cases mismatch')
        require(files['field_mapping.json']['previousComparisonCount']==len(files['field_mapping.json']['comparisonRows'])==116,'Mapping mismatch')
        return {'schools':len(schools),'masters':len(masters),'formalDoctoral':len(doctoral),'archivedDoctoral':len(archive),'legacyRules':len(rules),'legacyCases':62,'mapping':116}
    run('Original counts and reconciliation ledger',reconciled)
    def ids_links():
        for typ,orig in [('school',schools),('master',masters),('doctoral',doctoral),('archived',archive),('applicationRule',rules),('case',cases)]:require(len(entities[typ])==len(orig),f'duplicate {typ} IDs')
        all_ids=[eid for records in entities.values() for eid in records];require(len(all_ids)==len(set(all_ids)),'Cross-entity ID collision')
        require(not set(sidx)&set(NORTH_SCHOOL_IDS),'North America school ID collision')
        require(all(id.startswith('masters.eu-') for id in midx) and all(id.startswith('phd.eu-') for id in didx),'Cross-region project namespace mismatch')
        require(all(x['schoolId'] in sidx for x in masters+doctoral+archive),'Unmapped school ID')
        mapping=rec['legacyProgramMap'];require(len(set(mapping.values()))==len(mapping),'Two legacy IDs mapped to same master')
        require(all(pid in midx and midx[pid]['europe']['legacyProgramId']==old for old,pid in mapping.items()),'Legacy programme link broken')
        for r in rules:
            require(r['programId'] in midx and r['programId']==mapping[r['legacyProgramId']],f'Bad rule programme: {r["id"]}')
            require(r['relatedProgramId'] is None or r['relatedProgramId'] in midx,f'Bad related programme: {r["id"]}')
            require(r['id']==stable('rule.eu-',r['legacyRuleId']),f'Rule ID unstable {r["id"]}')
        rule_groups=defaultdict(set);case_groups=defaultdict(set)
        for r in rules:rule_groups[r['programId']].add(r['id'])
        for c in cases:
            require(c['schoolId'] in sidx,f'Bad case school {c["id"]}')
            for key in ['programId','candidateProgramId']:
                if c[key]:
                    require(c[key] in midx and midx[c[key]]['schoolId']==c['schoolId'],f'Bad case programme/school {c["id"]}')
                    case_groups[c[key]].add(c['id'])
            if c['derivedFrom']=='legacy_csv':require(c['id']==stable('case.eu-',c['legacyEvidenceId']),f'Case ID unstable {c["id"]}')
            if c['evidenceScope']=='院校':require(c['programId'] is None,f'Institution case incorrectly promoted {c["id"]}')
            expected_overlap={x['id'] for x in cases if c['derivedFrom']=='workbook_summary' and x['derivedFrom']=='legacy_csv' and x['schoolId']==c['schoolId'] and set(x['sources'])&set(c['sources'])}
            require(set(c['overlapWithLegacyCaseIds'])==expected_overlap,f'Case source-overlap mismatch {c["id"]}')
        for m in masters:
            require(set(m['europe']['ruleIds'])==rule_groups[m['id']],f'Rule backlink mismatch {m["id"]}')
            require(set(m['europe']['lingnan']['caseIds'])==case_groups[m['id']],f'Case backlink mismatch {m["id"]}')
        return {'uniqueEntityIds':len(all_ids),'northAmericaSchoolIdsCompared':len(NORTH_SCHOOL_IDS),'legacyProjectAliases':len(mapping),'rulesAndCasesLinked':True}
    run('IDs, cross-region namespaces and relational integrity',ids_links)
    def source_check():
        require(len(sources)==len(srcidx)==len({x['url'] for x in sources}),'Duplicate source URLs or IDs')
        urlidx={s['url']:s for s in sources};refs=set(); refcount=0
        for s in sources:
            require(s['id']==stable('src.',s['url']),f'Unstable source ID {s["id"]}')
            require(s['references'],f'Unreferenced source {s["id"]}')
            for ref in s['references']:
                require(ref['entityId'] in entities[ref['entityType']],f'Dangling source reference {ref}')
                require(ref['fields'],f'No field attribution {ref}')
                require((s['id'],ref['entityType'],ref['entityId']) not in refs,'Duplicate source entity reference')
                refs.add((s['id'],ref['entityType'],ref['entityId']));refcount+=1
        for typ,items in entities.items():
            for eid,item in items.items():
                for url in url_list(item):
                    require(url in urlidx,f'Unregistered URL for {eid}: {url}')
                    require((urlidx[url]['id'],typ,eid) in refs,f'Unlinked source {eid}: {url}')
                sections=[]
                if typ=='master': sections=[item['admissions'],item['outcomes']]
                elif typ=='doctoral':sections=[item['provenance']]
                elif typ in ('applicationRule','case'):sections=[item]
                for section in sections:
                    require(set(section['sourceIds'])=={urlidx[u]['id'] for u in section['sources']},f'Source ID list mismatch {eid}')
        return {'sourceURLs':len(sources),'entitySourceReferences':refcount,'unreferencedSources':0}
    run('Deduplicated sources and field references',source_check)
    def doctoral_check():
        decisions={x['entityId']:x for x in rec['doctoralDecisions']};cats=Counter()
        for p in doctoral:
            q=p['europe']['qualificationEvidence'];d=decisions[p['id']];require(q['classification'] in ('explicit','exception') and d['classification']==q['classification'],f'Ineligible doctoral {p["id"]}');cats[q['classification']]+=1
            require(q['officialEvidence'] and q['sources'],f'No qualification evidence {p["id"]}')
            require(p['cultivationType']=='本科直博（PhD）','Wrong common doctorate type')
            for val in [p['admission']['researchAndWriting'],p['admission']['supervisorContactPolicy'],p['europe']['applicationFlow'],p['europe']['fundingOriginal'],p['europe']['fundingDuration']]:require(isinstance(val,str) and bool(val.strip()),'Missing mandatory doctorate field without gap marker')
        for p in archive:require(decisions[p['id']]['classification'].startswith('excluded_'),'Archive qualification invalid')
        require(dict(cats)=={'explicit':10,'exception':6},f'Unexpected eligibility count: {cats}')
        return {'explicit':cats['explicit'],'exception':cats['exception'],'excluded':len(archive),'archivedCategoryCounts':dict(Counter(p['category'] for p in archive))}
    run('Doctoral bachelor-entry classification and required fields',doctoral_check)
    def states():
        require(Counter(p['recommendation']['infoStatus'] for p in masters)==quality['counts']['masterStatuses'],'Master state counts mismatch')
        require(Counter(p['provenance']['infoStatus'] for p in doctoral)==quality['counts']['doctoralStatuses'],'Doctoral state counts mismatch')
        require(Counter(p['reconciliation']['status'] for p in rules)==quality['counts']['ruleReconciliation'],'Rule state counts mismatch')
        for r in rules:
            if r['reconciliation']['status'] in ('conflict','snapshot_review') or r['requirementLevel']=='待核实':require(not r['reconciliation']['isAdmissionGate'],f'Unverified rule enabled {r["id"]}')
            if r['reconciliation']['isAdmissionGate']:require(r['requirementLevel']=='必需' and r['evidenceClass']=='官方硬性要求',f'Nonmandatory rule gate {r["id"]}')
        for p in masters:
            if p['europe']['intakeAvailability']=='closed':require(p['recommendation']['level']=='待核验','Closed intake marked recommended')
        for s in schools:
            ms=[p for p in masters if p['schoolId']==s['id']];ds=[p for p in doctoral if p['schoolId']==s['id']];cnt=Counter(p['identity']['degreeType'] for p in ms);c=s['counts'];require(c=={'programsTotal':len(ms)+len(ds),'masterTaughtIncludingOptionalResearch':cnt['授课型硕士']+cnt['授课型硕士／可选研究方向'],'masterResearch':cnt['研究型硕士'],'directPhD':len(ds),'masterUnclassified':cnt['待核验']},f'School counts wrong {s["id"]}')
        return {'master':quality['counts']['masterStatuses'],'doctoral':quality['counts']['doctoralStatuses'],'rules':quality['counts']['ruleReconciliation'],'schoolCountsRecomputed':len(schools)}
    run('Status, rule gate and recalculation checks',states)

    def budgets():
        coverage=quality['feeCoverage']; amounts=0; totals=0; living=0; housing=0; applications=0
        for p in masters:
            c=p['europe']['costs']; b=c['budgetBreakdownCny']; eid=p['id']
            t=c['tuitionCnyEstimate']; a=c['applicationFeeCnyEstimate']; low=c['totalBudgetLowCny']; high=c['totalBudgetHighCny']; mid=c['totalBudgetCnyEstimate']
            require(a==b['applicationFee'],f'{eid}: application fee component differs');
            if a is not None:
                applications+=1;require(a>=0 and bool(c['applicationFeeSources']) and c['applicationFeeAmountOriginal'] is not None and c['applicationFeeAmountOriginal']>=0 and c['applicationFeeCurrency'] in {'GBP','EUR','CHF','DKK','NOK','SEK','PLN'},f'{eid}: application fee missing original amount, currency, or source')
                rate=7.1757/{'EUR':1.0,'GBP':0.8365,'CHF':0.9293,'SEK':11.283,'DKK':7.4756,'NOK':10.7,'PLN':4.4383}[c['applicationFeeCurrency']]
                require(abs(a-c['applicationFeeAmountOriginal']*rate)<=0.011,f'{eid}: inconsistent application fee RMB conversion')
            else:
                require(c['applicationFeeAmountOriginal'] is None and c['applicationFeeCurrency'] is None,f'{eid}: unknown application fee assigned amount or currency')
            require(b['livingLow'] is not None and b['livingHigh'] is not None and 0<=b['livingLow']<=b['livingHigh'] and bool(c['budgetSources']),f'{eid}: living cost scenario invalid')
            living+=1;housing+=bool(c['housingSources'])
            if t is None:
                require(b['tuition'] is None and low is None and high is None and mid is None,f'{eid}: incomplete tuition produced total');continue
            amounts+=1
            require(t>=0 and b['tuition']==t and bool(c['tuitionSources']),f'{eid}: tuition component invalid or source missing')
            other=b['otherSchoolFees']; reserve=b['visaTravelAndSettlementReserve']; uplift=b['tuitionIncreaseReserve'];require(all(v is not None and v>=0 for v in (other,reserve,uplift)),f'{eid}: budget component missing or negative')
            expected_low=round((t+(a or 0)+other+b['livingLow']+reserve)/100)*100
            expected_high=round((t+(a or 0)+other+b['livingHigh']+reserve+uplift)/100)*100
            require((low,high,mid)==(expected_low,expected_high,round((expected_low+expected_high)/2/100)*100),f'{eid}: complete budget arithmetic mismatch')
            require(t<=low<=mid<=high,f'{eid}: inconsistent budget range');totals+=1
        require((amounts,totals,living,housing,applications)==(coverage['tuitionCnyAvailable'],coverage['totalBudgetCnyAvailable'],coverage['livingCostScenarioAvailable'],coverage['housingSeparateEvidenceAvailable'],coverage['applicationFeeCnyAvailable']),'Coverage report mismatches')
        return {'tuitionCnyAvailable':amounts,'totalBudgetsRecalculated':totals,'livingScenarios':living,'housingSeparateEvidence':housing,'applicationFees':applications,'missingTuitionPreserved':len(masters)-amounts}
    run('Fee coverage and budget arithmetic',budgets)

    def retrieval_check():
        pairs={'school':(sidx,{'qualification'}),'master':(midx,{'identity','admissions','outcomes'}),'doctoral':(didx,{'admissions','funding_outcomes'})}; ids_seen=set();sections=defaultdict(set)
        for path,rows in chunks.items():
            for c in rows:
                typ=c['entityType'];eid=c['entityId'];idx,allowed=pairs[typ];require(eid in idx,f'Unknown or archived retrieval entity {eid}')
                require(c['section'] in allowed and c['documentId']==eid and c['chunkId']==eid+'::'+c['section'],f'Bad chunk identity {c["chunkId"]}')
                require(c['chunkId'] not in ids_seen,'Duplicate chunk ID');ids_seen.add(c['chunkId']);sections[eid].add(c['section'])
                require(set(c['sourceIds'])<=set(srcidx),f'Unknown chunk sources {c["chunkId"]}')
                for sid in c['sourceIds']:require(any(r['entityType']==typ and r['entityId']==eid for r in srcidx[sid]['references']),f'Chunk unrelated source {c["chunkId"]}')
                require(c['metadata']['isActive'] is True and c['metadata']['schoolId'] in sidx,'Inactive chunk or missing school')
                require(bool(c['text'].strip()),'Empty chunk text')
        for typ,(idx,allowed) in pairs.items():
            for eid in idx:require(sections[eid]==allowed,f'Missing chunks {eid}')
        expected=len(schools)+3*len(masters)+2*len(doctoral);require(len(ids_seen)==expected,'Retrieval count mismatch')
        rm=files['retrieval/manifest.json'];require(rm['chunksTotal']==expected,'Retrieval manifest chunk count mismatch')
        for entry in rm['files']:
            p=DATA/'retrieval'/entry['path'];require(p.stat().st_size==entry['bytes'] and digest(p)==entry['sha256'],'Retrieval manifest hash mismatch '+entry['path']);require(entry['records']==len(read_jsonl(p)),'Retrieval records mismatch')
        return {'total':expected,'schools':len(schools),'masters':3*len(masters),'doctoral':2*len(doctoral),'archivedIndexed':0}
    run('Derived retrieval JSONL, references and manifest',retrieval_check)
    def hashes():
        expected={p.relative_to(DATA).as_posix() for p in DATA.rglob('*') if p.is_file() and p!=DATA/'manifest.json'}; listed={x['path'] for x in manifest['files']}; require(expected==listed,f'Manifest coverage differs: {expected^listed}')
        for f in manifest['files']:
            p=DATA/f['path']; require(digest(p)==f['sha256'] and p.stat().st_size==f['bytes'],f'Hash/size mismatch {f["path"]}')
            if f['records'] is not None: require(len(chunks.get(f['path'],files.get(f['path'])))==f['records'],f'Count mismatch {f["path"]}')
        expected_counts={'schools':len(schools),'masters':len(masters),'doctoralPrograms':len(doctoral),'archivedPrograms':len(archive),'sources':len(sources),'applicationRules':len(rules),'casesAndPartnerships':len(cases)}
        for k,v in expected_counts.items():require(manifest['counts'][k]==v,f'Manifest count mismatch {k}')
        return {'filesChecked':len(listed),'algorithm':'SHA-256','allBytesAndHashesMatch':True}
    run('Dataset manifest complete with size and SHA-256',hashes)
    def privacy():
        found=[]
        for p in ROOT.rglob('*'):
            if p.is_file() and excluded_artifact(p):found.append(p.name)
        require(not found,f'Personal or excluded artifacts: {found}')
        # Source data only; schema/script patterns are intentionally not scanned as literals.
        bad=[]
        for name,objs in [(n,files[n]) for n in ('schools.json','programs.json','doctoral_programs.json','archived_programs.json','application_rules.json','cases_and_partnerships.json','sources.json')]:
            t=json.dumps(objs,ensure_ascii=False)
            if EMAIL_RE.search(t) or PHONE_RE.search(t) or REDACT_RE.search(t) or re.search(r'(?i)(sk-[A-Za-z0-9_-]{20,}|AKIA[A-Z0-9]{16}|gh[pousr]_[A-Za-z0-9]{30,}|[?&](?:api[_-]?key|access[_-]?token|password|secret)=([^\s"&\[]+))',t):bad.append(name)
        require(not bad,f'Potential contact or credential strings in {bad}')
        return {'personalFilesFound':0,'credentialContactPatternMatches':0,'casePolicy':'anonymous summaries and public sources; automatic pattern scan plus prior field inspection, no private source files'}
    run('Public-package privacy and credential pattern scan',privacy)
    if opts.offline or not (opts.workbook.exists() and opts.legacy_dir.exists()):
        CHECKS.append({'check':'Direct input workbook and CSV comparison','status':'SKIP','detail':'原始本地文件未提供；仅完成内部对账。'})
    else:
        def direct_input():
            from openpyxl import load_workbook
            inp=rec['input'];require(digest(opts.workbook)==inp['workbookSha256'],'Workbook hash changed')
            for f in inp['legacyFiles']:require(digest(opts.legacy_dir/f['name'])==f['sha256'],f'CSV input changed {f["name"]}')
            w=load_workbook(opts.workbook,read_only=True,data_only=True);rm=sheet(w,'硕士项目总表');rs=sheet(w,'院校总表');rp=sheet(w,'博士项目总表');rf=sheet(w,'北美字段对照');w.close()
            require(set(midx)=={r['项目ID'] for r in rm} and set(sidx)=={r['院校ID'] for r in rs},'Master/school ID mismatch with workbook')
            for r in rm:require(midx[r['项目ID']]['europe']['sourceFields']==raw_fields(r),f'Master raw fields changed {r["项目ID"]}')
            for r in rs:require(sidx[r['院校ID']]['europe']['sourceFields']==raw_fields(r),f'School raw fields changed {r["院校ID"]}')
            for r in rp:
                q=qualification(r);is_direct=q['status'] in ('explicit','exception'); current=didx.get(r['博士项目ID']) if is_direct else aidx.get('archived.'+r['博士项目ID'].removeprefix('phd.'))
                require(current and current['europe']['sourceFields']==raw_fields(r),f'Doctoral raw row or decision mismatch {r["博士项目ID"]}')
            require(files['field_mapping.json']['comparisonRows']==[raw_fields(r) for r in rf],'Original 116 mapping rows changed')
            p=read_csv(opts.legacy_dir/'01_programs.csv');rr=read_csv(opts.legacy_dir/'02_application_rules.csv');cc=read_csv(opts.legacy_dir/'03_cases_and_partnerships.csv');rule_old={r['legacyRuleId']:r for r in rules};case_old={c['legacyEvidenceId']:c for c in cases if c['legacyEvidenceId']}
            require(len(p)==26 and len(rr)==885 and len(cc)==62,'Unexpected old CSV count')
            for old in p:
                current=midx[rec['legacyProgramMap'][old['program_id']]];require(current['europe']['legacyProgram']==legacy_fields(old),f'Legacy programme fields lost {old["program_id"]}')
            for old in rr:
                current=rule_old[old['rule_id']];require(current['legacyFields']==legacy_fields(old),f'Legacy rule fields lost {old["rule_id"]}')
                require(current['relatedProgramId']==(rec['legacyProgramMap'].get(old['related_program_id']) if old['related_program_id'] else None),f'Related legacy ID mismatch {old["rule_id"]}')
            for old in cc:require(case_old[old['evidence_id']]['legacyFields']==legacy_fields(old),f'Legacy case fields lost {old["evidence_id"]}')
            return {'masterRows':len(rm),'schoolRows':len(rs),'doctoralPathRows':len(rp),'mappingRows':len(rf),'legacyProgrammeRows':len(p),'legacyRuleRows':len(rr),'legacyCaseRows':len(cc),'rawFieldsPreservedAfterPublicSanitization':True,'originalHashesMatch':True}
        run('Direct input workbook and CSV comparison',direct_input)
    counts=manifest['counts'];return report(counts,opts)


def report(counts,opts):
    state='FAIL' if any(x['status']=='FAIL' for x in CHECKS) else 'PASS';out={'status':state,'executedAt':datetime.now(timezone.utc).isoformat(timespec='seconds'),'checks':CHECKS,'counts':counts,'passed':sum(x['status']=='PASS' for x in CHECKS),'failed':sum(x['status']=='FAIL' for x in CHECKS),'skipped':sum(x['status']=='SKIP' for x in CHECKS)}
    (ROOT/'validation_report.json').write_text(json.dumps(out,ensure_ascii=False,indent=2)+'\n',encoding='utf-8')
    for check in CHECKS:print(f"{check['status']:4} {check['check']}"+(f": {check['detail']}" if check['status']=='FAIL' else ''))
    print(f"{state}: {out['passed']} passed, {out['failed']} failed, {out['skipped']} skipped")
    return 0 if state=='PASS' else 1

if __name__=='__main__':raise SystemExit(main())
