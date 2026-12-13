import type { Eet2Status, PaymentMethod } from './types.js';

export type EetPracticeMode = 'STANDARD' | 'EET_OFF';

export function resolveEet2InitialStatus(params: {
  paymentMethod: PaymentMethod;
  isContactPayment: boolean;
  practiceMode: EetPracticeMode;
  offline?: boolean;
}): Eet2Status {
  if (!params.isContactPayment || params.paymentMethod === 'bank_transfer') {
    return 'skipped_non_contact';
  }
  if (params.practiceMode === 'EET_OFF') {
    return 'exempt';
  }
  if (params.offline) {
    return 'pending';
  }
  return 'sent';
}

export function buildPohodaXml(docs: Array<{
  docNumber: string;
  variableSymbol: string;
  issuedAt: string;
  totalNet: number;
  totalVat: number;
  totalGross: number;
}>): string {
  const rows = docs
    .map(
      (d) =>
        `  <inv:invoice><inv:invoiceHeader><inv:number><typ:numberRequested>${d.docNumber}</typ:numberRequested></inv:number><inv:symVar>${d.variableSymbol}</inv:symVar><inv:date>${d.issuedAt.slice(0, 10)}</inv:date></inv:invoiceHeader><inv:invoiceSummary><inv:homeCurrency><typ:priceNone>${d.totalNet.toFixed(2)}</typ:priceNone><typ:priceHighVAT>${d.totalVat.toFixed(2)}</typ:priceHighVAT><typ:priceHighSum>${d.totalGross.toFixed(2)}</typ:priceHighSum></inv:homeCurrency></inv:invoiceSummary></inv:invoice>`
    )
    .join('\n');
  return `<?xml version="1.0" encoding="UTF-8"?>\n<dat:dataPack version="2.0" application="Vet360">\n${rows}\n</dat:dataPack>`;
}

function escapeXml(value: unknown): string {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

export function buildIsdocXml(params: {
  doc: {
    id: string;
    docType: string;
    docNumber: string;
    variableSymbol: string;
    issuedAt: string;
    dueDate?: string;
    totalNet: number;
    totalVat: number;
    totalGross: number;
    items: Array<{
      code: string;
      name: string;
      quantity: number;
      unit: string;
      unitPriceNet: number;
      vatRate: number;
    }>;
  };
  practice: {
    name: string;
    ico?: string;
    dic?: string;
    iban?: string;
    isVatPayer?: boolean;
  };
  client?: {
    displayName: string;
    ico?: string;
    dic?: string;
    street?: string;
    city?: string;
    zip?: string;
  };
}): string {
  const { doc, practice, client } = params;
  const docTypeCode = doc.docType === 'credit_note' ? '5' : '1';
  const issueDate = doc.issuedAt.slice(0, 10);
  const dueDate = (doc.dueDate ?? doc.issuedAt).slice(0, 10);
  const vatApplicable = practice.isVatPayer ?? Boolean(practice.dic);

  const taxBuckets = new Map<number, { taxable: number; tax: number }>();

  const linesXml = doc.items
    .map((item, idx) => {
      const effectiveVatRate = vatApplicable ? item.vatRate : 0;
      const lineNet = Math.round(item.quantity * item.unitPriceNet * 100) / 100;
      const lineVat = Math.round(lineNet * (effectiveVatRate / 100) * 100) / 100;
      const lineGross = Math.round((lineNet + lineVat) * 100) / 100;

      const bucket = taxBuckets.get(effectiveVatRate) ?? { taxable: 0, tax: 0 };
      bucket.taxable = Math.round((bucket.taxable + lineNet) * 100) / 100;
      bucket.tax = Math.round((bucket.tax + lineVat) * 100) / 100;
      taxBuckets.set(effectiveVatRate, bucket);

      return `    <InvoiceLine>
      <ID>${idx + 1}</ID>
      <InvoicedQuantity unitCode="${escapeXml(item.unit)}">${item.quantity}</InvoicedQuantity>
      <LineExtensionAmount>${lineNet.toFixed(2)}</LineExtensionAmount>
      <LineExtensionAmountTaxInclusive>${lineGross.toFixed(2)}</LineExtensionAmountTaxInclusive>
      <LineExtensionTaxAmount>${lineVat.toFixed(2)}</LineExtensionTaxAmount>
      <UnitPrice>${item.unitPriceNet.toFixed(2)}</UnitPrice>
      <ClassifiedTaxCategory>
        <Percent>${effectiveVatRate}</Percent>
        <VATCalculationMethod>0</VATCalculationMethod>
      </ClassifiedTaxCategory>
      <Item>
        <Description>${escapeXml(item.name)}</Description>
        <SellersItemIdentification><ID>${escapeXml(item.code)}</ID></SellersItemIdentification>
      </Item>
    </InvoiceLine>`;
    })
    .join('\n');

  const taxSubTotalsXml = Array.from(taxBuckets.entries())
    .map(([rate, bucket]) => {
      const taxIncl = Math.round((bucket.taxable + bucket.tax) * 100) / 100;
      return `    <TaxSubTotal>
      <TaxableAmount>${bucket.taxable.toFixed(2)}</TaxableAmount>
      <TaxAmount>${bucket.tax.toFixed(2)}</TaxAmount>
      <TaxInclusiveAmount>${taxIncl.toFixed(2)}</TaxInclusiveAmount>
      <AlreadyClaimedTaxableAmount>0.00</AlreadyClaimedTaxableAmount>
      <AlreadyClaimedTaxAmount>0.00</AlreadyClaimedTaxAmount>
      <AlreadyClaimedTaxInclusiveAmount>0.00</AlreadyClaimedTaxInclusiveAmount>
      <DifferenceTaxableAmount>${bucket.taxable.toFixed(2)}</DifferenceTaxableAmount>
      <DifferenceTaxAmount>${bucket.tax.toFixed(2)}</DifferenceTaxAmount>
      <DifferenceTaxInclusiveAmount>${taxIncl.toFixed(2)}</DifferenceTaxInclusiveAmount>
      <TaxCategory>
        <Percent>${rate}</Percent>
      </TaxCategory>
    </TaxSubTotal>`;
    })
    .join('\n');

  return `<?xml version="1.0" encoding="utf-8"?>
<Invoice xmlns="http://isdoc.cz/namespace/2013" version="6.0.2">
  <DocumentType>${docTypeCode}</DocumentType>
  <ID>${escapeXml(doc.docNumber)}</ID>
  <UUID>${escapeXml(doc.id)}</UUID>
  <IssueDate>${escapeXml(issueDate)}</IssueDate>
  <TaxPointDate>${escapeXml(issueDate)}</TaxPointDate>
  <VATApplicable>${vatApplicable ? 'true' : 'false'}</VATApplicable>
  <LocalCurrencyCode>CZK</LocalCurrencyCode>
  <CurrRate>1</CurrRate>
  <RefCurrRate>1</RefCurrRate>
  <AccountingSupplierParty>
    <Party>
      <PartyIdentification><ID>${escapeXml(practice.ico ?? '00000000')}</ID></PartyIdentification>
      <PartyName><Name>${escapeXml(practice.name)}</Name></PartyName>
      ${practice.dic ? `<PartyTaxScheme><CompanyID>${escapeXml(practice.dic)}</CompanyID><TaxScheme>VAT</TaxScheme></PartyTaxScheme>` : ''}
    </Party>
  </AccountingSupplierParty>
  <AccountingCustomerParty>
    <Party>
      <PartyIdentification><ID>${escapeXml(client?.ico ?? '00000000')}</ID></PartyIdentification>
      <PartyName><Name>${escapeXml(client?.displayName ?? 'Konečný zákazník')}</Name></PartyName>
      ${
        client?.street || client?.city
          ? `<PostalAddress><StreetName>${escapeXml(client?.street ?? '')}</StreetName><CityName>${escapeXml(client?.city ?? '')}</CityName><PostalZone>${escapeXml(client?.zip ?? '')}</PostalZone><Country><IdentificationCode>CZ</IdentificationCode></Country></PostalAddress>`
          : ''
      }
    </Party>
  </AccountingCustomerParty>
  <InvoiceLines>
${linesXml}
  </InvoiceLines>
  <TaxTotal>
${taxSubTotalsXml}
    <TaxAmount>${doc.totalVat.toFixed(2)}</TaxAmount>
  </TaxTotal>
  <LegalMonetaryTotal>
    <TaxExclusiveAmount>${doc.totalNet.toFixed(2)}</TaxExclusiveAmount>
    <TaxInclusiveAmount>${doc.totalGross.toFixed(2)}</TaxInclusiveAmount>
    <AlreadyClaimedTaxExclusiveAmount>0.00</AlreadyClaimedTaxExclusiveAmount>
    <AlreadyClaimedTaxInclusiveAmount>0.00</AlreadyClaimedTaxInclusiveAmount>
    <DifferenceTaxExclusiveAmount>${doc.totalNet.toFixed(2)}</DifferenceTaxExclusiveAmount>
    <DifferenceTaxInclusiveAmount>${doc.totalGross.toFixed(2)}</DifferenceTaxInclusiveAmount>
    <PayableRoundingAmount>0.00</PayableRoundingAmount>
    <PaidDepositsAmount>0.00</PaidDepositsAmount>
    <PayableAmount>${doc.totalGross.toFixed(2)}</PayableAmount>
  </LegalMonetaryTotal>
  <PaymentMeans>
    <Payment>
      <PaidAmount>${doc.totalGross.toFixed(2)}</PaidAmount>
      <PaymentMeansCode>42</PaymentMeansCode>
      <Details>
        <PaymentDueDate>${escapeXml(dueDate)}</PaymentDueDate>
        ${practice.iban ? `<IBAN>${escapeXml(practice.iban)}</IBAN>` : ''}
        <VariableSymbol>${escapeXml(doc.variableSymbol)}</VariableSymbol>
      </Details>
    </Payment>
  </PaymentMeans>
</Invoice>`;
}
