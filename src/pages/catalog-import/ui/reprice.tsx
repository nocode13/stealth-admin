import { ReloadOutlined } from '@ant-design/icons';
import {
  Alert,
  Button,
  Col,
  Empty,
  Flex,
  Popconfirm,
  Row,
  Segmented,
  Space,
  Spin,
  Table,
  Tag,
  Typography,
  type TableProps,
} from 'antd';
import { useUnit } from 'effector-react';

import { ListingTitle, formatListingCode } from '@/entities/listing';
import { formatAmount, thousandsSeparator } from '@/shared/lib/currency/currency';
import { formatDate } from '@/shared/lib/format';

import type { RepriceRow, RepriceStatus } from '../lib/reprice';
import type { factory } from '../model';
import { SKIPPED_STATUSES, type RepriceFilter, type RepriceResult } from '../reprice-model';
import { RateInput } from './rate-input';

type Model = ReturnType<typeof factory>;

const STATUSES: Record<RepriceStatus, { label: string; color: string }> = {
  ready: { label: 'к обновлению', color: 'blue' },
  same: { label: 'без изменений', color: 'green' },
  noWholesale: { label: 'нет опта', color: 'default' },
  conflict: { label: 'опт расходится по листам', color: 'red' },
  noRate: { label: 'нет курса', color: 'gold' },
};

const FILTERS: { value: RepriceFilter; label: string }[] = [
  { value: 'ready', label: 'К обновлению' },
  { value: 'same', label: 'Без изменений' },
  { value: 'skipped', label: 'Не трогаем' },
  { value: 'all', label: 'Все' },
];

const matchesFilter = (filter: RepriceFilter, row: RepriceRow) => {
  switch (filter) {
    case 'skipped':
      return SKIPPED_STATUSES.includes(row.status);
    case 'all':
      return true;
    default:
      return row.status === filter;
  }
};

const usd = (value: number | null) => (value === null ? '—' : `${value.toLocaleString('ru-RU')} $`);

const ResultTag = ({ result }: { result: RepriceResult | undefined }) => {
  if (!result) return null;
  return result.status === 'done' ? (
    <Tag color="green">обновлено</Tag>
  ) : (
    <Typography.Text type="danger">Ошибка: {result.error}</Typography.Text>
  );
};

export const Reprice = ({ model }: { model: Model }) => {
  const { reprice } = model;
  const [system, rate, systemPending, prices, data, filter, selected, results, run, busy, pricesPending] = useUnit([
    model.$system,
    model.$rate,
    model.$systemPending,
    reprice.$prices,
    reprice.$data,
    reprice.$filter,
    reprice.$selected,
    reprice.$results,
    reprice.$run,
    reprice.$busy,
    reprice.$pricesPending,
  ]);

  const rows = data?.rows ?? [];
  const visible = rows.filter((row) => matchesFilter(filter, row));
  const counts = Object.fromEntries(
    FILTERS.map(({ value }) => [value, rows.filter((row) => matchesFilter(value, row)).length]),
  ) as Record<RepriceFilter, number>;
  const readyIds = rows.filter((row) => row.status === 'ready').map((row) => row.listing.id);
  const sellerName = (id: string) => system?.sellers.find((seller) => seller.id === id)?.name ?? '—';

  const columns: TableProps<RepriceRow>['columns'] = [
    {
      title: 'Позиция',
      key: 'listing',
      render: (_, { listing }) => (
        <Flex vertical gap={0}>
          <Typography.Text strong>{formatListingCode(listing.code)}</Typography.Text>
          <ListingTitle name={listing.catalogItem.name} variant={listing} />
        </Flex>
      ),
    },
    {
      title: 'Прайс',
      key: 'price',
      render: (_, row) => (
        <Flex vertical gap={0}>
          <span>{row.priceName}</span>
          <Typography.Text type="secondary" style={{ fontSize: 12 }}>
            {row.sku}
          </Typography.Text>
        </Flex>
      ),
    },
    { title: 'Продавец', key: 'seller', render: (_, { listing }) => sellerName(listing.sellerId) },
    { title: 'Розница', key: 'retail', align: 'right', render: (_, row) => usd(row.retailUsd) },
    { title: 'Опт', key: 'wholesale', align: 'right', render: (_, row) => usd(row.wholesaleUsd) },
    {
      title: 'Себестоимость, сум',
      key: 'cost',
      render: (_, row) => (
        <Flex vertical gap={0}>
          <span>
            {formatAmount(Number(row.listing.costPrice))}
            {row.status === 'ready' && row.newSum !== null && <> → <b>{thousandsSeparator(row.newSum)}</b></>}
          </span>
          {row.importRate !== null && row.status !== 'same' && (
            <Typography.Text type="secondary" style={{ fontSize: 12 }}>
              курс импорта {thousandsSeparator(Math.round(row.importRate))}
            </Typography.Text>
          )}
        </Flex>
      ),
    },
    {
      title: '≈ На витрине, сум',
      key: 'retailPrice',
      render: (_, row) => (
        <span>
          {row.listing.price ? formatAmount(Number(row.listing.price)) : '—'}
          {row.status === 'ready' && row.approxRetailTiyin !== null && <> → ≈ {formatAmount(row.approxRetailTiyin)}</>}
        </span>
      ),
    },
    {
      title: 'Статус',
      key: 'status',
      render: (_, row) => (
        <Space size={[4, 4]} wrap>
          <Tag color={STATUSES[row.status].color}>{STATUSES[row.status].label}</Tag>
          {row.warnings.map((warning) => (
            <Tag key={warning} color="gold">
              {warning}
            </Tag>
          ))}
          <ResultTag result={results[row.listing.id]} />
        </Space>
      ),
    },
  ];

  return (
    <Flex vertical gap="middle" style={{ width: '100%' }}>
      <Row gutter={[12, 12]} align="middle">
        <Col xs={12} lg={4}>
          <RateInput value={rate} onChange={model.rateChanged} />
        </Col>
        <Col xs={12} lg={20}>
          <Typography.Text type="secondary">
            {data?.importRate
              ? `Курс, по которому шёл импорт (себестоимость ÷ розница): ≈ ${thousandsSeparator(Math.round(data.importRate))}`
              : 'Курс импорта не восстановить: нет позиций с розницей'}
          </Typography.Text>
        </Col>
        <Col xs={24}>
          <Flex gap={12} align="center" wrap>
            <Button
              icon={<ReloadOutlined />}
              loading={systemPending || pricesPending}
              disabled={busy}
              onClick={() => model.refreshClicked()}
            >
              Обновить данные
            </Button>
            <Typography.Text type="secondary">
              {prices
                ? `Прайс: ${prices.source} · ${Object.keys(prices.codes).length} кодов · собран ${formatDate(prices.createdAt)}`
                : ''}
              {data ? ` · позиций с кодом, которого нет в прайсе: ${data.notInPrice}` : ''}
            </Typography.Text>
          </Flex>
        </Col>
      </Row>

      <Alert
        type="info"
        showIcon
        title="Себестоимость = опт из прайса × курс. Позиция ищется по коду (sku) у любого продавца. Без опта позицию не трогаем. Розницу на витрине бэкенд пересчитает сам по ступеням наценки."
      />

      {!prices && !pricesPending && (
        <Empty
          description={
            <>
              Прайса нет. Собери его:{' '}
              <Typography.Text code>
                cd tools/catalog-import && python prices.py --excel &quot;../../../прайс 18,10.xlsx&quot;
              </Typography.Text>{' '}
              и нажми «Обновить данные».
            </>
          }
        />
      )}

      {prices && !system && <Spin />}

      {data && (
        <>
          <Segmented
            options={FILTERS.map(({ value, label }) => ({ value, label: `${label} · ${counts[value]}` }))}
            value={filter}
            onChange={(value) => reprice.filterChanged(value as RepriceFilter)}
          />

          <Flex gap={12} align="center" wrap>
            <Popconfirm
              title={`Обновить себестоимость у ${selected.length} позиций?`}
              description="Розница на витрине пересчитается сразу"
              okText="Применить"
              cancelText="Отмена"
              disabled={busy || !selected.length || !rate}
              onConfirm={() => reprice.applyClicked()}
            >
              <Button type="primary" loading={busy} disabled={busy || !selected.length || !rate}>
                Применить к {selected.length}
              </Button>
            </Popconfirm>
            {busy && (
              <>
                <Typography.Text>
                  {run.done + run.failed} / {run.total}
                </Typography.Text>
                <Button onClick={() => reprice.stopClicked()}>Остановить</Button>
              </>
            )}
            <Button type="link" disabled={busy} onClick={() => reprice.selectionChanged(readyIds)}>
              Выбрать все
            </Button>
            <Button type="link" disabled={busy} onClick={() => reprice.selectionChanged([])}>
              Снять все
            </Button>
          </Flex>

          <Table
            rowKey={(row) => row.listing.id}
            dataSource={visible}
            columns={columns}
            pagination={false}
            size="small"
            rowSelection={
              filter === 'ready' || filter === 'all'
                ? {
                    selectedRowKeys: selected.map((row) => row.listing.id),
                    getCheckboxProps: (row) => ({ disabled: busy || row.status !== 'ready' }),
                    onChange: (keys) => reprice.selectionChanged(keys.map(String)),
                  }
                : undefined
            }
          />
        </>
      )}
    </Flex>
  );
};
