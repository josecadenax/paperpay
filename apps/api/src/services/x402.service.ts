import {
  STELLAR_NETWORK,
  USDC_TESTNET_CONTRACT,
  USDC_TESTNET_ISSUER,
  X402PaymentRequiredHeader,
  X402PaymentSignatureHeader,
  parseStroops,
} from '@paperpay/shared';
import { config } from '../config';
import { decodeBase64Json } from '../utils/base64';

/** Resultado de liquidar un pago. */
export interface SettlementResult {
  success: boolean;
  txHash: string;
  /**
   * Lo que la red le entregó a la editorial, en stroops. Solo viene cuando el
   * pago pasó por el contrato de reparto: es el dato que el panel del autor
   * muestra como cobrado (#92).
   */
  publisherStroops?: string;
}

export class X402Service {
  public createPaymentRequirement(
    paperId: string,
    title: string,
    amountStroops: string,
    publisherWallet: string,
  ): X402PaymentRequiredHeader {
    // Con contrato de reparto, el lector firma `pay` y la editorial cobra el 98% (#75).
    const splitter = config.splitterContractId
      ? { contractId: config.splitterContractId, publisher: publisherWallet }
      : undefined;
    return {
      accepts: [
        {
          scheme: 'exact',
          network: STELLAR_NETWORK,
          asset: USDC_TESTNET_CONTRACT,
          amount: amountStroops, // precio del artículo en stroops (E2)
          payTo: config.stellarTreasuryPublicKey,
          maxTimeoutSeconds: 300,
          extra: {
            paperId,
            title,
            ...(splitter ? { splitter } : {}),
          },
        },
      ],
    };
  }

  public parseSignatureHeader(rawHeader: string): X402PaymentSignatureHeader {
    try {
      // Intentar primero como Base64
      return decodeBase64Json<X402PaymentSignatureHeader>(rawHeader);
    } catch {
      try {
        // Intentar como JSON plano
        return JSON.parse(rawHeader) as X402PaymentSignatureHeader;
      } catch {
        throw new Error('Formato de cabecera PAYMENT-SIGNATURE inválido. Debe ser JSON o Base64.');
      }
    }
  }

  public async settlePayment(
    signaturePayload: X402PaymentSignatureHeader,
    paperId: string,
    amountStroops: string,
    publisherWallet: string,
  ): Promise<SettlementResult> {
    if (signaturePayload.scheme !== 'exact' || signaturePayload.network !== STELLAR_NETWORK ||
        !signaturePayload.signature || !signaturePayload.signerPublicKey) {
      throw new Error('Firma o clave pública del lector no proporcionada en la cabecera.');
    }

    const isPlaceholder = signaturePayload.signature === 'unsigned-demo-signature' ||
      signaturePayload.signature.startsWith('mock_') ||
      signaturePayload.signature.startsWith('demo_');
    if (isPlaceholder) {
      if (!config.demoPayments) throw new Error('Los pagos simulados están deshabilitados.');
      return { success: true, txHash: `mock_tx_${Date.now().toString(16)}_${Math.random().toString(16).slice(2, 10)}` };
    }

    console.log(`[x402Service] Iniciando liquidación para paper ${paperId} desde wallet ${signaturePayload.signerPublicKey}`);

    // Pago por el contrato de reparto (#75): el sobre invoca `pay` en vez de pagar directo.
    if (await this.invokesContract(signaturePayload.signature)) {
      return this.settleViaSplitter(signaturePayload, paperId, amountStroops, publisherWallet);
    }

    // Modo 1: SELF_SETTLE (Fallback con cuenta operativa del backend)
    if (config.selfSettle) {
      return this.selfSettle(signaturePayload, paperId, amountStroops);
    }

    // Modo 2: Facilitador OpenZeppelin Channels
    try {
      return await this.settleViaOpenZeppelin(signaturePayload, paperId, amountStroops);
    } catch (err: unknown) {
      const errorMsg = err instanceof Error ? err.message : String(err);
      console.warn(`[x402Service] Facilitador de OpenZeppelin falló o no disponible: ${errorMsg}`);

      throw new Error(`Error en facilitador x402: ${errorMsg}`);
    }
  }

  private async settleViaOpenZeppelin(
    payload: X402PaymentSignatureHeader,
    paperId: string,
    amountStroops: string
  ): Promise<SettlementResult> {
    const response = await fetch(config.openZeppelinChannelsUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-API-Key': config.openZeppelinApiKey,
      },
      body: JSON.stringify({
        scheme: 'exact',
        network: STELLAR_NETWORK,
        signature: payload.signature,
        signer: payload.signerPublicKey,
        asset: USDC_TESTNET_CONTRACT,
        amount: amountStroops,
        payTo: config.stellarTreasuryPublicKey,
        metadata: { paperId },
      }),
    });

    if (!response.ok) {
      const errorBody = await response.text();
      throw new Error(`OpenZeppelin Channels HTTP ${response.status}: ${errorBody}`);
    }

    const result = (await response.json()) as { success?: boolean; txHash?: string };
    if (result.success !== true || !result.txHash || !/^[0-9a-f]{64}$/i.test(result.txHash)) {
      throw new Error('El facilitador no confirmó una transacción válida.');
    }
    return {
      success: true,
      txHash: result.txHash,
    };
  }

  private async selfSettle(
    payload: X402PaymentSignatureHeader,
    _paperId: string,
    amountStroops: string
  ): Promise<SettlementResult> {
    console.log('[x402Service] Evaluando liquidación en modo SELF_SETTLE...');

    const { Transaction, Networks, Horizon } = await import('@stellar/stellar-sdk');

    let tx;
    try {
      tx = new Transaction(payload.signature, Networks.TESTNET);
    } catch {
      throw new Error('El campo signature no es un XDR de transacción válido.');
    }
    if (tx.source !== payload.signerPublicKey) {
      throw new Error('La wallet firmante no coincide con el origen de la transacción.');
    }

    // Validación de seguridad para MVP: la transacción paga a nuestra tesorería,
    // en USDC, al menos el precio del artículo (E2).
    const priceStroops = BigInt(amountStroops);
    let isValidPayment = false;
    const USDC_ISSUER = 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5';

    for (const op of tx.operations) {
      if (op.type === 'payment' && (!op.source || op.source === payload.signerPublicKey) &&
          op.destination === config.stellarTreasuryPublicKey) {
        // En stellar-sdk, amount viene como string decimal (ej. "0.5000000")
        const opStroops = parseStroops(op.amount);
        const isUSDC = op.asset && !op.asset.isNative() && op.asset.code === 'USDC' && op.asset.issuer === USDC_ISSUER;

        if (isUSDC && opStroops !== null && opStroops >= priceStroops) {
          isValidPayment = true;
          break;
        }
      }
    }

    if (!isValidPayment) {
      const priceUsdc = (Number(priceStroops) / 10_000_000).toFixed(2);
      throw new Error(`La transacción no contiene un pago válido (${priceUsdc} USDC) hacia la tesorería de PaperPay.`);
    }

    const server = new Horizon.Server('https://horizon-testnet.stellar.org');
    
    try {
      const response = await server.submitTransaction(tx);
      console.log(`✅ Transacción confirmada en Testnet! Hash: ${response.hash}`);
      return {
        success: true,
        txHash: response.hash,
      };
    } catch (err: any) {
      console.error('❌ Error enviando transacción a Horizon:', err.response?.data || err.message);
      throw new Error('Fallo al liquidar la transacción en la red Stellar.');
    }
  }

  private async invokesContract(signature: string): Promise<boolean> {
    const { Transaction, Networks } = await import('@stellar/stellar-sdk');
    try {
      return new Transaction(signature, Networks.TESTNET).operations.some((op) => op.type === 'invokeHostFunction');
    } catch {
      return false; // No es un sobre válido: lo rechaza la ruta de siempre con su mensaje.
    }
  }

  /**
   * Liquida un pago por el contrato de reparto. Antes de enviar comprueba que el sobre
   * llame a `pay` de nuestro contrato con el lector, el artículo, la editorial y el
   * precio exactos; después, que la red haya movido el monto del lector solo a la
   * editorial y a la tesorería.
   */
  private async settleViaSplitter(
    payload: X402PaymentSignatureHeader,
    paperId: string,
    amountStroops: string,
    publisherWallet: string,
  ): Promise<SettlementResult> {
    if (!config.splitterContractId) {
      throw new Error('Esta API no cobra por contrato de reparto.');
    }
    const { Transaction, Networks, Address, scValToNative, rpc, xdr } = await import('@stellar/stellar-sdk');

    const tx = new Transaction(payload.signature, Networks.TESTNET);
    const signer = payload.signerPublicKey;
    if (tx.source !== signer) {
      throw new Error('La wallet firmante no coincide con el origen de la transacción.');
    }
    const [op] = tx.operations;
    if (tx.operations.length !== 1 || op.type !== 'invokeHostFunction' || (op.source && op.source !== signer)) {
      throw new Error('La transacción debe tener una sola llamada al contrato de reparto.');
    }
    if (op.func.switch() !== xdr.HostFunctionType.hostFunctionTypeInvokeContract()) {
      throw new Error('La transacción no invoca un contrato.');
    }
    const call = op.func.invokeContract();
    const contractId = Address.fromScAddress(call.contractAddress()).toString();
    const fn = call.functionName().toString();
    const args = call.args();
    if (contractId !== config.splitterContractId || fn !== 'pay' || args.length !== 4) {
      throw new Error('La transacción no llama a `pay` del contrato de reparto de PaperPay.');
    }

    const [payer, paidPaperId, publisher, amount] = args.map((arg) => scValToNative(arg) as unknown);
    if (payer !== signer) throw new Error('El pagador del contrato no es la wallet firmante.');
    if (paidPaperId !== paperId) throw new Error('El pago es por otro artículo.');
    if (publisher !== publisherWallet) throw new Error('El pago no va a la editorial de este artículo.');
    if (typeof amount !== 'bigint' || amount !== BigInt(amountStroops)) {
      const priceUsdc = (Number(amountStroops) / 10_000_000).toFixed(2);
      throw new Error(`El monto del pago no es el precio del artículo (${priceUsdc} USDC).`);
    }

    const server = new rpc.Server(config.rpcUrl);
    const sent = await server.sendTransaction(tx);
    if (sent.status === 'ERROR' || sent.status === 'TRY_AGAIN_LATER') {
      console.error('[x402Service] La red no aceptó el pago por contrato:', sent.status, sent.hash);
      throw new Error('La red Stellar no aceptó la transacción. Revisa saldo y trustline de USDC e inténtalo de nuevo.');
    }

    // stellar-sdk 13 no lee la respuesta de getTransaction del protocolo actual:
    // la confirmación sale de Horizon, que responde en JSON.
    const publisherStroops = await this.requireSplitOnHorizon(sent.hash, signer, amountStroops, publisherWallet);
    console.log(`✅ Pago por contrato confirmado en Testnet. Hash: ${sent.hash}`);
    return { success: true, txHash: sent.hash, publisherStroops };
  }

  /**
   * Comprueba el reparto en Horizon y devuelve lo que recibió la wallet de la
   * editorial, en stroops. Si la editorial es la tesorería (artículo sin autor
   * propio), las dos partes caen en la misma cuenta y el resultado es el total.
   */
  private async requireSplitOnHorizon(
    txHash: string,
    payer: string,
    amountStroops: string,
    publisherWallet: string,
  ): Promise<string> {
    const deadline = Date.now() + 30_000;
    let transaction: { successful?: boolean } | null = null;
    while (Date.now() < deadline) {
      const res = await fetch(`${config.horizonUrl}/transactions/${txHash}`, { signal: AbortSignal.timeout(8000) })
        .catch(() => null);
      if (res?.ok) {
        transaction = (await res.json()) as { successful?: boolean };
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 1500));
    }
    if (!transaction) {
      // Pudo entrar después: no se da por no pagado (se consulta la red antes de reintentar).
      throw new Error(`La red no confirmó la transacción ${txHash} a tiempo; consúltala antes de reintentar.`);
    }
    if (transaction.successful !== true) {
      throw new Error('La transacción del contrato falló en la red.');
    }

    const res = await fetch(`${config.horizonUrl}/transactions/${txHash}/operations`, { signal: AbortSignal.timeout(8000) });
    const body = (await res.json()) as {
      _embedded?: { records?: Array<{ asset_balance_changes?: Array<{
        type?: string; from?: string; to?: string; amount?: string; asset_code?: string; asset_issuer?: string;
      }> }> };
    };
    const changes = body._embedded?.records?.[0]?.asset_balance_changes ?? [];
    const allowed = new Set([publisherWallet, config.stellarTreasuryPublicKey]);
    let total = BigInt(0);
    let toPublisher = BigInt(0);
    for (const change of changes) {
      const stroops = parseStroops(change.amount);
      if (change.type !== 'transfer' || change.from !== payer || !change.to || !allowed.has(change.to) ||
          change.asset_code !== 'USDC' || change.asset_issuer !== USDC_TESTNET_ISSUER || stroops === null) {
        throw new Error('El contrato movió fondos distintos de los esperados.');
      }
      total += stroops;
      if (change.to === publisherWallet) toPublisher += stroops;
    }
    if (total !== BigInt(amountStroops)) {
      throw new Error('El contrato no cobró el precio exacto del artículo.');
    }
    return toPublisher.toString();
  }
}

export const x402Service = new X402Service();
