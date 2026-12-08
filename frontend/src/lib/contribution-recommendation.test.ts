import { describe, expect, it } from 'vitest'
import {
  calcularFilaPrioridadeAtivos,
  calcularIdadeDinamica,
  calcularMetasPorIdade,
  calcularRecomendacaoAporteMensal,
  dividirReservaECarteira,
  simularEvolucaoMensal,
} from './contribution-recommendation'

describe('Motor de Recomendação de Aporte Mensal (Reserva + Carteira Boglehead)', () => {
  describe('Passo 1: Divisão entre Reserva de Emergência e Carteira', () => {
    it('Fase 1 (Colchão Inicial): aloca 100% na Reserva quando saldoReservaAtual < 1x custoEssencialMensal', () => {
      const res = dividirReservaECarteira(500, 3000, 2500)
      expect(res.fase).toBe(1)
      expect(res.nomeFase).toBe('colchao_inicial')
      expect(res.aporteReservaBase).toBe(500)
      expect(res.orcamentoCarteira).toBe(0)
    })

    it('Fase 2 (Construção Híbrida): aloca 80% na Reserva e 20% na Carteira quando saldo está entre 1x e 6x o custo essencial', () => {
      const res = dividirReservaECarteira(500, 3000, 3000)
      expect(res.fase).toBe(2)
      expect(res.nomeFase).toBe('construcao_hibrida')
      expect(res.aporteReservaBase).toBe(400)
      expect(res.orcamentoCarteira).toBe(100)
    })

    it('Fase 3 (Reserva Completa): aloca 0% na Reserva e 100% na Carteira quando saldoReservaAtual >= 6x custoEssencialMensal', () => {
      const res = dividirReservaECarteira(500, 3000, 18000)
      expect(res.fase).toBe(3)
      expect(res.nomeFase).toBe('reserva_completa')
      expect(res.aporteReservaBase).toBe(0)
      expect(res.orcamentoCarteira).toBe(500)
    })
  })

  describe('Passo 2: Porcentagens-Alvo pela Idade', () => {
    it('calcula metas para 29 anos: 29% B5P211, 5% BTC e 66% MUND11 (soma = 100%)', () => {
      const metas = calcularMetasPorIdade(29)
      expect(metas.B5P211).toBeCloseTo(0.29, 6)
      expect(metas.BTC).toBeCloseTo(0.05, 6)
      expect(metas.MUND11).toBeCloseTo(0.66, 6)
      expect(metas.MUND11 + metas.B5P211 + metas.BTC).toBeCloseTo(1.0, 6)
    })

    it('calcula a idade dinamicamente a partir da data de nascimento', () => {
      const refDate = new Date(2026, 9, 30) // 30/10/2026
      expect(calcularIdadeDinamica('1997-07-12', refDate)).toBe(29)
      expect(calcularIdadeDinamica('1997-12-15', refDate)).toBe(28)
    })
  })

  describe('Passo 3: Fila de Prioridade sem divisão por zero quando carteira começa em R$ 0', () => {
    it('calcula o boloTotal com R$ 0 iniciais + R$ 100 de orçamento e prioriza MUND11', () => {
      const metas = calcularMetasPorIdade(29)
      const fila = calcularFilaPrioridadeAtivos(
        { MUND11: 0, B5P211: 0, BTC: 0 },
        100,
        metas
      )
      expect(fila.saldoCarteiraAtual).toBe(0)
      expect(fila.boloTotal).toBe(100)
      expect(fila.ativoPrioritario).toBe('MUND11')
      expect(fila.filaOrdenada.map((i) => i.ativo)).toEqual(['MUND11', 'B5P211', 'BTC'])
      expect(fila.filaOrdenada[0].quantoFalta).toBe(66)
      expect(fila.filaOrdenada[1].quantoFalta).toBe(29)
      expect(fila.filaOrdenada[2].quantoFalta).toBe(5)
    })
  })

  describe('Cenário Base: Evolução do Mês 1 ao Mês 5 (Idade: 29, Sobra: R$ 500, MUND11: R$ 95, B5P211: R$ 116)', () => {
    it('evolui corretamente do Mês 1 ao Mês 5 aplicando cotas inteiras, regra do Flex e varredura de troco', () => {
      const evolucao = simularEvolucaoMensal(
        {
          sobraPrevistaMes: 500,
          custoEssencialMensal: 3000,
          saldoReservaAtual: 3000, // Fase 2 (Construção Híbrida: R$ 400 base reserva / R$ 100 carteira)
          idadeUsuario: 29,
          saldosAtuaisCarteira: { MUND11: 0, B5P211: 0, BTC: 0 },
          precosCota: { MUND11: 95, B5P211: 116 },
          margemFlexReserva: 30,
          ticketMinimoBTC: 25,
        },
        5
      )

      expect(evolucao).toHaveLength(5)

      // Mês 1: Carteira R$ 0 -> MUND11 mais atrasado (falta R$ 66). Compra 1 cota de MUND11 (R$ 95) e devolve R$ 5 de troco para a Reserva (R$ 405).
      const mes1 = evolucao[0]
      expect(mes1.ativoVencedor).toBe('MUND11')
      expect(mes1.compras.MUND11.cotas).toBe(1)
      expect(mes1.compras.B5P211.cotas).toBe(0)
      expect(mes1.compras.BTC.valorTotal).toBe(0)
      expect(mes1.trocoDevolvidoReserva).toBe(5)
      expect(mes1.flexUtilizado).toBe(0)
      expect(mes1.aporteReservaFinal).toBe(405)
      expect(mes1.saldosFinaisCarteira).toEqual({ MUND11: 95, B5P211: 0, BTC: 0 })

      // Mês 2: Carteira tem MUND11=95. Bolo=195. Meta B5P211=56,55 (falta R$ 56,55) > MUND11 (falta R$ 33,70).
      // B5P211 custa R$ 116 > R$ 100, usa Regra do Flex tirando R$ 16 da Reserva -> compra 1 cota B5P211 e Reserva recebe R$ 384.
      const mes2 = evolucao[1]
      expect(mes2.ativoVencedor).toBe('B5P211')
      expect(mes2.compras.B5P211.cotas).toBe(1)
      expect(mes2.compras.MUND11.cotas).toBe(0)
      expect(mes2.compras.BTC.valorTotal).toBe(0)
      expect(mes2.flexUtilizado).toBe(16)
      expect(mes2.trocoDevolvidoReserva).toBe(0)
      expect(mes2.aporteReservaFinal).toBe(384)
      expect(mes2.saldosFinaisCarteira).toEqual({ MUND11: 95, B5P211: 116, BTC: 0 })

      // Mês 3: Carteira tem MUND11=95, B5P211=116. Bolo=311. MUND11 falta R$ 110,26 -> compra 1 cota MUND11 (R$ 95) e Reserva recebe R$ 405.
      const mes3 = evolucao[2]
      expect(mes3.ativoVencedor).toBe('MUND11')
      expect(mes3.compras.MUND11.cotas).toBe(1)
      expect(mes3.compras.B5P211.cotas).toBe(0)
      expect(mes3.aporteReservaFinal).toBe(405)
      expect(mes3.saldosFinaisCarteira).toEqual({ MUND11: 190, B5P211: 116, BTC: 0 })

      // Mês 4: Carteira tem MUND11=190, B5P211=116. Bolo=406. MUND11 falta R$ 77,96 -> compra 1 cota MUND11 (R$ 95) e Reserva recebe R$ 405.
      const mes4 = evolucao[3]
      expect(mes4.ativoVencedor).toBe('MUND11')
      expect(mes4.compras.MUND11.cotas).toBe(1)
      expect(mes4.compras.B5P211.cotas).toBe(0)
      expect(mes4.aporteReservaFinal).toBe(405)
      expect(mes4.saldosFinaisCarteira).toEqual({ MUND11: 285, B5P211: 116, BTC: 0 })

      // Mês 5: Carteira tem MUND11=285, B5P211=116. Bolo=501.
      // Quanto falta: MUND11 = R$ 45,66, B5P211 = R$ 29,29, BTC = R$ 25,05.
      // MUND11 vence e compra +1 cota de R$ 95, devolvendo R$ 5 para a Reserva (R$ 405).
      const mes5 = evolucao[4]
      expect(mes5.ativoVencedor).toBe('MUND11')
      expect(mes5.transparencia.find((t) => t.ativo === 'MUND11')?.quantoFalta).toBeCloseTo(45.66, 2)
      expect(mes5.transparencia.find((t) => t.ativo === 'B5P211')?.quantoFalta).toBeCloseTo(29.29, 2)
      expect(mes5.transparencia.find((t) => t.ativo === 'BTC')?.quantoFalta).toBeCloseTo(25.05, 2)
      expect(mes5.compras.MUND11.cotas).toBe(1)
      expect(mes5.compras.B5P211.cotas).toBe(0)
      expect(mes5.aporteReservaFinal).toBe(405)
      expect(mes5.saldosFinaisCarteira).toEqual({ MUND11: 380, B5P211: 116, BTC: 0 })
    })

    it('aloca em BTC quando BTC assume a liderança de atraso e supera o ticket mínimo de R$ 25', () => {
      // Estado em que MUND11=570 e B5P211=232, BTC=0 e orcamentoCarteira=100 -> boloTotal=902
      // Meta BTC = 45,10 (falta 45,10), Meta B5P211 = 261,58 (falta 29,58), Meta MUND11 = 595,32 (falta 25,32)
      const res = calcularRecomendacaoAporteMensal({
        sobraPrevistaMes: 500,
        custoEssencialMensal: 3000,
        saldoReservaAtual: 5000,
        idadeUsuario: 29,
        saldosAtuaisCarteira: { MUND11: 570, B5P211: 232, BTC: 0 },
        precosCota: { MUND11: 95, B5P211: 116 },
        margemFlexReserva: 30,
        ticketMinimoBTC: 25,
      })

      expect(res.ativoVencedor).toBe('BTC')
      expect(res.compras.BTC.valorTotal).toBeCloseTo(45.1, 2)
      expect(res.compras.MUND11.cotas).toBe(0)
      expect(res.compras.B5P211.cotas).toBe(0)
      // Sobra R$ 54,90 de troco do orçamento da carteira que volta para a Reserva (400 + 54,90 = 454,90)
      expect(res.trocoDevolvidoReserva).toBeCloseTo(54.9, 2)
      expect(res.aporteReservaFinal).toBeCloseTo(454.9, 2)
    })
  })
})
