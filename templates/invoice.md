---
locale: es-AR
page: A4
margin: 20mm
header: "{{company.name}} | | Factura {{number}}"
footer: Página {{page}} de {{pages}}
---

# Factura {{number}}

:::columns 60 40
**{{company.name}}**\
CUIT {{company.taxId}}
+++
**Cliente:** {{customer.name}}\
**Fecha:** {{issuedAt | date:dd/MM/yyyy}}
:::

| # | Descripción | Cant. | Precio | Importe |
| --: | :-- | --: | --: | --: |
{{#each items as item}}
| {{itemIndex}} | {{item.description}} | {{item.quantity}} | {{item.price | currency:ARS}} | {{item.amount | currency:ARS}} |
{{/each}}
| | **Total** | | | **{{total | currency:ARS}}** |

{{#if paid}}
:::tip Pagada
Recibimos el pago. ¡Gracias, {{customer.name}}!
:::
{{else}}
:::warning Pendiente de pago
Vence el {{dueAt | date:dd/MM/yyyy}}. Podés [pagar en línea]({{paymentUrl}}).
:::
{{/if}}
