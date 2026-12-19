import {
	scanCalls,
	absent,
	unknown as unresolved,
	type ImportedCall
} from '@absolutejs/doctor/source';
import type { DiagnosticsProvider, Finding } from '@absolutejs/doctor';
import { dirname, join } from 'node:path';
import * as rules from './validation';

const pkg = '@absolutejs/health';
const optionsAt = new Map<string, number>([
	['probeCheck', 2],
	['metricsCheck', 3],
	['httpCheck', 2],
	['thresholdCheck', 3],
	['freshnessCheck', 3],
	['withStartupGrace', 1],
	['createHealthChecker', 0],
	['healthPlugin', 0]
] as const);
function samePackage(file: string) {
	try {
		return (
			Bun.resolveSync(pkg + '/manifest.json', dirname(file)) ===
			join(import.meta.dir, 'manifest.json')
		);
	} catch {
		return false;
	}
}
function inspect(call: ImportedCall): Pick<Finding, 'status' | 'detail'> {
	let partial = false;
	const read = (value: unknown) => {
		if (value === unresolved) {
			partial = true;
			return rules.dynamic;
		}
		return value === absent ? undefined : value;
	};
	const field = (key: string) => read(call.literal(key));
	const arg = (index: number, key?: string) =>
		read(call.argumentLiteral!(index, key));
	const issues = new Set<string>();
	function add(issue?: string) {
		if (issue) issues.add(issue);
	}
	switch (call.name) {
		case 'createHealthChecker': {
			add(rules.timeout(field('defaultTimeoutMs')));
			const checks = call.members?.('checks', 'list');
			if (!checks) {
				if (call.invalidList?.('checks')) add('Supply an array of checks.');
				else if (call.literal('checks') !== absent) partial = true;
			}
			const names = new Set<string>();
			for (const item of checks ?? []) {
				const name = read(item.literal('name'));
				add(
					rules.definition(
						name,
						read(item.literal('kind')),
						read(item.literal('timeoutMs')),
						read(item.callback('check'))
					)
				);
				if (typeof name === 'string') {
					if (names.has(name)) add(rules.duplicate);
					names.add(name);
				}
			}
			break;
		}
		case 'healthPlugin':
			if (call.literal('checker') !== unresolved)
				add('Provide a health checker.');
			add(
				rules.routes(
					field('livenessPath'),
					field('readinessPath'),
					field('describe'),
					field('describePath')
				)
			);
			break;
		case 'withStartupGrace':
			add(rules.grace(field('graceMs'), field('startedAt')));
			break;
		default:
			add(rules.definition(arg(0), field('kind'), field('timeoutMs'), true));
			if (call.name === 'thresholdCheck')
				add(
					rules.threshold(arg(2, 'warn'), arg(2, 'fail'), arg(2, 'direction'))
				);
			if (call.name === 'freshnessCheck')
				add(rules.freshness(arg(2, 'warnAfterMs'), arg(2, 'failAfterMs')));
	}
	if (issues.size) return { status: 'fail', detail: [...issues].join(' ') };
	return partial
		? {
				status: 'skip',
				detail: 'Dynamic settings or composed checks need runtime validation.'
			}
		: {
				status: 'ok',
				detail:
					'Static Health settings checked. Probe execution and runtime wiring remain unverified.'
			};
}
const provider: DiagnosticsProvider = {
	contract: 1,
	check(ctx) {
		const findings: Finding[] = [];
		const result = scanCalls(
			ctx.root,
			(code) => code.includes(pkg),
			(call, { id, file, label }) => {
				if (call.from !== pkg || call.method || !optionsAt.has(call.name))
					return;
				if (findings.length >= 96) return false;
				const result = samePackage(call.importFile ?? file)
					? inspect(call)
					: {
							status: 'skip' as const,
							detail:
								'Different Health installation. Check from its project root.'
						};
				findings.push({ id, label: label + ' ' + call.name, ...result });
			},
			ctx.signal,
			{
				followImports: true,
				optionsArguments: new Map(
					[...optionsAt].map(([name, index]) => [
						JSON.stringify([pkg, name]),
						index
					])
				)
			}
		);
		if (
			result.truncated ||
			result.skipped ||
			result.configIssues ||
			result.presetWarning ||
			findings.length >= 96
		)
			findings.push({
				id: 'partial',
				label: 'Health discovery',
				status: 'warn',
				detail:
					'Scan may be incomplete. Check project size, source syntax and import aliases.'
			});
		if (!findings.length && ctx.scope !== 'quick')
			findings.push({
				id: 'wiring',
				label: 'Health wiring',
				status: 'skip',
				detail: 'No supported Health calls found.'
			});
		return findings;
	}
};
export default provider;
