import { InputNumber } from 'antd';

/** Курс USD → сум: общий для карточек партии и переоценки. */
export const RateInput = ({ value, onChange }: { value: number | null; onChange: (rate: number | null) => void }) => (
  <InputNumber
    style={{ width: '100%' }}
    min={1}
    precision={0}
    prefix="1 $ ="
    suffix="сум"
    placeholder="курс"
    value={value}
    status={value ? undefined : 'error'}
    onChange={(next) => onChange(next === null ? null : Number(next))}
  />
);
