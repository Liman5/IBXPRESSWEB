(async () => {
  try {
    const api = 'http://localhost:4001';
    console.log('API base:', api);

    // 1) create payment
    const createRes = await fetch(`${api}/payments`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ sellerId: 'seller_1', method: 'Local', amount: 1000, meta: { orderId: 'o1', orderNumber: 'CMD-1001' } })
    });
    const created = await createRes.json();
    console.log('CREATED:', created);
    const txId = created && created.id;
    if (!txId) {
      console.error('No tx id returned, aborting');
      process.exit(1);
    }

    // 2) mark completed
    const compRes = await fetch(`${api}/payments/${txId}/status`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'completed' })
    });
    const compOut = await compRes.json();
    console.log('MARKED COMPLETED:', compOut);

    // 3) seller requests release
    const relRes = await fetch(`${api}/payments/${txId}/release`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ by: 'seller' })
    });
    const relOut = await relRes.json();
    console.log('SELLER REQUESTED RELEASE:', relOut);

    // 4) list transactions for seller
    const txsRes = await fetch(`${api}/sellers/seller_1/transactions`);
    const txs = await txsRes.json();
    console.log('TRANSACTIONS:', txs);

    // 5) admin approve (call release again)
    const appr = await fetch(`${api}/payments/${txId}/release`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ by: 'admin' }) });
    const apprOut = await appr.json();
    console.log('ADMIN APPROVED:', apprOut);

    // 6) final transactions
    const finalRes = await fetch(`${api}/sellers/seller_1/transactions`);
    const finalTxs = await finalRes.json();
    console.log('FINAL TRANSACTIONS:', finalTxs);

    process.exit(0);
  } catch (err) {
    console.error('Error in test flow', err);
    process.exit(2);
  }
})();
