import { useEffect, useState } from 'react';
import { Box, Card, CardContent, Typography } from '@mui/material';

import B3Dialog from '@/components/B3Dialog';
import B3Spin from '@/components/spin/B3Spin';
import { B3NoData } from '@/components/table/B3NoData';
import { useMobile } from '@/hooks/useMobile';
import { useB3Lang } from '@/lib/lang';
import { usePickerLocale } from '@/lib/lang/usePickerLocale';
import { getInvoicePaymentHistory } from '@/shared/service/b2b';
import { handleGetCorrespondingCurrency } from '@/utils/b3CurrencyFormat';
import { dateWithLocaleSupport } from '@/utils/b3DateFormat';

interface PaymentsHistoryProps {
  open: boolean;
  setOpen: (bool: boolean) => void;
  currentInvoiceId: string;
}

interface PaymentsHistoryList {
  node: InvoiceData;
}

interface InvoiceData {
  id: string;
  paymentType: string;
  invoiceId: number;
  amount: {
    code: string;
    value: string;
  };
  transactionType: string;
  referenceNumber: string;
  createdAt: number;
}

interface HistoryListProps {
  list: PaymentsHistoryList[];
  dateLocale: string;
  dateReceivedLabel: string;
}

function Title({ title }: { title: string }) {
  return (
    <Typography
      sx={{
        fontWeight: 'bold',
        pr: '5px',
      }}
    >
      {title}:
    </Typography>
  );
}

function HistoryList({ list, dateLocale, dateReceivedLabel }: HistoryListProps) {
  return (
    <>
      {list.map((item: PaymentsHistoryList) => {
        const {
          node: { createdAt, amount, paymentType, transactionType, referenceNumber, id },
        } = item;

        return (
          <Card
            key={id}
            sx={{
              mb: '10px',
            }}
          >
            <CardContent
              sx={{
                color: '#313440',
                wordBreak: 'break-word',
              }}
            >
              <Box
                sx={{
                  display: 'flex',
                }}
              >
                <Title title={dateReceivedLabel} />
                <Typography variant="body1">
                  {createdAt ? dateWithLocaleSupport(Number(createdAt), dateLocale) : '-'}
                </Typography>
              </Box>
              <Box
                sx={{
                  display: 'flex',
                }}
              >
                <Title title="Amount" />
                <Typography variant="body1">
                  {handleGetCorrespondingCurrency(amount.code, Number(amount?.value || 0))}
                </Typography>
              </Box>
              <Box
                sx={{
                  display: 'flex',
                }}
              >
                <Title title="Transaction type" />
                <Typography variant="body1">{transactionType}</Typography>
              </Box>
              <Box
                sx={{
                  display: 'flex',
                }}
              >
                <Title title="Payment type" />
                <Typography variant="body1">{paymentType}</Typography>
              </Box>
              <Box
                sx={{
                  display: 'flex',
                }}
              >
                <Title title="Reference" />
                <Typography variant="body1">{referenceNumber || '–'}</Typography>
              </Box>
            </CardContent>
          </Card>
        );
      })}
    </>
  );
}

function PaymentsHistory({ open, setOpen, currentInvoiceId }: PaymentsHistoryProps) {
  const b3Lang = useB3Lang();
  const { adapterLocale } = usePickerLocale();
  const [isMobile] = useMobile();
  const [loading, setLoading] = useState<boolean>(false);

  const [list, setList] = useState<PaymentsHistoryList[] | []>([]);

  useEffect(() => {
    const init = async () => {
      setLoading(true);
      const {
        allReceiptLines: { edges = [] },
      } = await getInvoicePaymentHistory(Number(currentInvoiceId));

      setList(edges);
      setLoading(false);
    };

    if (open && currentInvoiceId) {
      init();
    }
  }, [open, currentInvoiceId]);

  return (
    <B3Dialog
      isOpen={open}
      leftSizeBtn=""
      rightSizeBtn="ok"
      title={b3Lang('invoice.paymentHistory.title')}
      showLeftBtn={false}
      handRightClick={() => setOpen(false)}
    >
      <Box
        sx={{
          width: isMobile ? '100%' : '384px',
          maxHeight: '600px',
        }}
      >
        <B3Spin isSpinning={loading}>
          <Box
            sx={{
              display: 'flex',
              flexDirection: 'column',
              flex: 1,
            }}
          >
            {list.length ? (
              <HistoryList
                list={list}
                dateLocale={adapterLocale}
                dateReceivedLabel={b3Lang('invoice.paymentHistory.dateReceived')}
              />
            ) : (
              <B3NoData />
            )}
          </Box>
        </B3Spin>
      </Box>
    </B3Dialog>
  );
}

export default PaymentsHistory;
