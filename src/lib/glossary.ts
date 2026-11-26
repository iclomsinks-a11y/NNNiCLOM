export interface GlossaryEntry {
  es: string;
  zh: string;
  category: 'engineering' | 'legal';
}

export const ICLOM_GLOSSARY: GlossaryEntry[] = [
  { es: 'retranqueo', zh: '后退间隙/阶梯位', category: 'engineering' },
  { es: 'doble eje hueco', zh: '双空心轴', category: 'engineering' },
  { es: 'subrogación', zh: '合同转让', category: 'legal' },
  { es: 'modelo de utilidad', zh: '实用新型专利', category: 'legal' },
  { es: 'fregadero enrasado', zh: '齐平水槽', category: 'engineering' },
  { es: 'royalty', zh: '特许权使用费', category: 'legal' },
];
