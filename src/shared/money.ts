const peso = new Intl.NumberFormat('en-PH', { style: 'currency', currency: 'PHP' })

export const formatPeso = (centavos: number): string => peso.format(centavos / 100)
