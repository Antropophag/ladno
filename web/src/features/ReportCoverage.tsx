import { Button } from '@mantine/core';
import { Link } from 'react-router-dom';
import type { Report } from '../lib/api';
import styles from './ReportCoverage.module.css';

const number = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 4 });
const plurals = new Intl.PluralRules('ru-RU', { maximumFractionDigits: 4 });

export function pointsLabel(points: number) {
  const form = plurals.select(points);
  const unit = form === 'one' ? 'балл' : form === 'many' ? 'баллов' : 'балла';
  return `${number.format(points)} ${unit}`;
}

type CoverageProps = {
  report: Pick<Report, 'coverage' | 'view' | 'members'>;
  expanded?: boolean;
  onToggle?: () => void;
};

export function ReportCoverage({ report, expanded, onToggle }: CoverageProps) {
  const { included, total } = report.coverage;
  const missing = total - included;
  const actions = plurals.select(missing) === 'one' ? 'действия' : 'действий';
  const reason = report.view === 'personal'
    ? 'не хватает одной или обеих личных оценок.'
    : 'ещё не согласован вес.';
  const details = 'Какие записи не вошли?';

  return <div className={styles.coverage}>
    <strong>Учтено {included} из {total} действий</strong>
    {!total && <div>За этот период нет основных действий.</div>}
    {missing > 0 && <>
      <div>Для {missing} {actions} {reason}</div>
      {report.members.length < 2 ? (
        <Link to="/us">Пригласить партнёра</Link>
      ) : onToggle ? (
        <Button variant="subtle" onClick={onToggle} aria-expanded={expanded}>
          {expanded ? 'Скрыть записи' : details}
        </Button>
      ) : (
        <Button variant="subtle" component={Link} to="/contribution#excluded">{details}</Button>
      )}
    </>}
  </div>;
}
