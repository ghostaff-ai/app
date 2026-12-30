import { describe, expect, it } from 'vitest';
import { googleAccessEnough, googleAccessWords, googleGrantCommand, parseGoogleResource } from '../src';

const as = (raw: string) => {
  const r = parseGoogleResource(raw);
  return r && [r.kind, r.resource];
};

describe('a Google Cloud resource', () => {
  it('is read as people and agents write it', () => {
    expect(as('ordago-prod')).toEqual(['project', 'ordago-prod']);
    expect(as(' ordago-prod:ordago_bi ')).toEqual(['dataset', 'ordago-prod.ordago_bi']);
    expect(as('`ordago-prod.agentes.organizadores`')).toEqual(['table', 'ordago-prod.agentes.organizadores']);
    expect(as('gs://ordago-transcripciones/')).toEqual(['bucket', 'gs://ordago-transcripciones']);
  });

  it('is nothing else: no path, no command, no address', () => {
    for (const raw of ['', 'x', 'Ordago', 'gs://', 'gs://a/b', 'gs://a/../b', 'ordago-prod.', 'ordago-prod.a.b.c', "ordago-prod.a'; drop", 'ordago-prod.a b', 'https://x.com', 'ordago-prod.$(id)', 'ordago-prod.a\nb'])
      expect(as(raw), raw).toBeNull();
  });

  it('is enough when it gives what is needed', () => {
    expect(googleAccessEnough('read', 'write')).toBe(true);
    expect(googleAccessEnough('write', 'read')).toBe(false);
    expect(googleAccessEnough('query', null)).toBe(false);
    expect(googleAccessWords('write', 'read')).toBe('Puede leer, le falta escribir');
  });

  it('is granted by one command, with the least role', () => {
    const a = 'org-1@t.iam.gserviceaccount.com';
    expect(googleGrantCommand('ordago-prod', 'query', a)).toBe(`gcloud projects add-iam-policy-binding ordago-prod --member='serviceAccount:${a}' --role='roles/bigquery.jobUser' --condition=None`);
    expect(googleGrantCommand('ordago-prod.bi', 'read', a)).toBe(`bq query --project_id=ordago-prod --use_legacy_sql=false 'GRANT \`roles/bigquery.dataViewer\` ON SCHEMA \`ordago-prod.bi\` TO "serviceAccount:${a}"'`);
    expect(googleGrantCommand('ordago-prod.bi.t', 'write', a)).toContain('`roles/bigquery.dataEditor` ON TABLE `ordago-prod.bi.t`');
    expect(googleGrantCommand('gs://fotos', 'write', a)).toBe(`gcloud storage buckets add-iam-policy-binding gs://fotos --member='serviceAccount:${a}' --role='roles/storage.objectUser'`);
  });
});
