export interface GlossaryEntry {
  es: string;
  en: string;
  zh: string;
  category: 'engineering' | 'legal';
}

export const ICLOM_GLOSSARY: GlossaryEntry[] = [
  { es: 'retranqueo', en: 'stepped recess / setback', zh: '后退间隙/阶梯位', category: 'engineering' },
  { es: 'doble eje hueco', en: 'double hollow shaft', zh: '双空心轴', category: 'engineering' },
  { es: 'subrogación', en: 'contract assignment / subrogation', zh: '合同转让', category: 'legal' },
  { es: 'modelo de utilidad', en: 'utility model patent', zh: '实用新型专利', category: 'legal' },
  { es: 'fregadero enrasado', en: 'flush-mounted sink', zh: '齐平水槽', category: 'engineering' },
  { es: 'royalty', en: 'royalty', zh: '特许权使用费', category: 'legal' },
];
