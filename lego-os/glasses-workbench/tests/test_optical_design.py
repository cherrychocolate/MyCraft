import unittest
from optical_design import review

class OpticalContract(unittest.TestCase):
    def test_generated_styles_preserve_locked_content_and_report_overflow(self):
        fixed={'type':'text','locked':True,'color':'red'}
        result=review({'elements':[dict(fixed),{'type':'text','color':'black','fontSize':9,'x':578}, {'type':'card','x':32,'y':32,'w':220,'h':100}]})
        self.assertEqual(result['elements'][0],fixed)
        self.assertEqual(result['elements'][1]['background'],'transparent')
        self.assertEqual(result['elements'][1]['fontSize'],32)
        self.assertEqual(result['elements'][2]['background'],'#ffffff30')
        self.assertEqual(len(result['designReview']['warnings']),1)

    def test_brainstorm_is_unchanged(self):
        self.assertEqual(review({'ideas':[]}),{'ideas':[]})
