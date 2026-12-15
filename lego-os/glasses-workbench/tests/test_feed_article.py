import unittest
from feed_article import Article, read

class ArticleTests(unittest.TestCase):
    def test_publisher_body_only(self):
        p=Article()
        p.feed('<p>Menu</p><div id="paragraph"><p data-vmark="0">One <b>title</b></p><div><p>Two</p></div></div><p>Footer</p>')
        self.assertEqual(p.parts,['One title','Two'])

    def test_block_other_hosts(self):
        for url in ['https://www.ithome.com.invalid/a','https://www.ithome.com@localhost/a','http://www.theverge.com/a']:
            with self.assertRaises(ValueError):
                read(url)
